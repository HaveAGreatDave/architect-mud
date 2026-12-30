// THE STUDIO — a map editor that edits FILES (map-pipeline-spec §10).
//
//   npm run studio            → http://localhost:5180
//   npm run studio -- 5200    → pick another port
//
// Local-only. Do not expose it.
//
// WHAT MAKES IT DIFFERENT FROM THE DEV PANEL
// ──────────────────────────────────────────
// The dev panel's Maps tab edits a live database and syncs files afterwards. This
// reads and writes `content/` and nothing else — there is no database in this
// process at all, so "it looked right in the tool and shipped wrong" has no
// mechanism. Two properties do the work:
//
//   THE PREVIEW IS THE SHIP. Tiles are drawn from the render spec produced by
//   scripts/content/derive.mjs — the same module content:import runs. This server
//   owns no palette, no fill table and no contrast function, so it cannot draw a
//   colour the build would not produce. (That is the §2.3 contract; the dev panel
//   had three private copies of it before step 3 deleted them.)
//
//   THE FORM IS THE CATALOG. Every field in the inspector comes from
//   client/shared/tagCatalog.js — label, shape, group, help, enum options,
//   refTable. There are no hand-written form fields, so a column added to the
//   catalog is editable here immediately and one that isn't catalogued cannot be
//   typed into by accident.
//
// WRITES ARE VALIDATED BEFORE THEY LAND. Every save runs the same shape checks
// content:lint runs (validateZoneColumns / validateTags) plus the schema's own
// column list, and refuses on error. The Studio must not be able to author
// something the deploy gate will reject — finding out at push time is exactly the
// loop this replaces.

import { createServer } from 'node:http';
import { readFile, writeFile, rename, stat, unlink } from 'node:fs/promises';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CONTENT_DIR, canonicalJson, schemaColumnsOf, readPalette, assetRefIds, readContentTree } from '../../scripts/content/lib.mjs';
// The registry, for omitWhenNull. NOT a second copy of it: a Studio save and a
// content:export have to produce the same bytes, and the way that stops being an
// aspiration is by reading the rule instead of retyping it. This file used to
// carry `k === 'audio_theme_id' || k === 'marker'` as literals, which meant a
// third omitted column added to the registry would silently make every
// subsequent no-op save produce a diff — quietly voiding the one property the
// whole tool is built on.
import { contentEntries } from '../../server/models/content-registry.js';
// No `projectEdges`: deriveWorld runs it and returns its results, so importing it
// here is how a second, unmemoised copy of the edge projection gets called on a
// request path. /api/lint did exactly that until it was reading `world()` instead.
import { deriveWorld, deriveMapName, gridKey, featureProvenance, autoTileFamily, terrainTileName } from '../../scripts/content/derive.mjs';
import { applyAnchor, expectedAnchor } from '../../scripts/content/map-anchor.mjs';
// The two structural operations, as pure planners. They live beside derive.mjs and
// map-anchor.mjs for the same reason those do: regress drives them without a server,
// and a rule about what moving a building means must have exactly one home.
import { planMove, planRotate, buildingOf, attachmentsOf, isBuildingish } from '../../scripts/content/transform.mjs';
import { lintContentTree } from '../../scripts/content/lint.mjs';
import { biomeOf } from '../../plugins/flight/biomes.js';
// tags.js pulls in client/shared/tagCatalog.js for its side effect, so the
// catalog the game validates against is the catalog this tool builds forms from.
import { validateTags, validateZoneColumns, zoneColumnCatalog, districtColumnCatalog, validateDistrictColumns, TAG_CATALOG } from '../../server/engine/tags.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2]) || 5180;

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
};
const json = (res, code, obj) => send(res, code, JSON.stringify(obj));
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
function foreignOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return true;
  const o = req.headers.origin;
  if (!o || o === 'null') return !!o;
  try { return !LOCAL_HOSTS.has(new URL(o).hostname); } catch { return true; }
}
const readBody = (req) => new Promise((resolve, reject) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => resolve(b)); req.on('error', reject);
});

// ── The content tree, in memory ──────────────────────────────────────────────
// Read once, kept current by every write going through saveZone(). A file the
// Studio did not write (a git pull, a hand edit) needs a restart, which is the
// honest tradeoff for never serving a tile that disagrees with disk.
// Six tables were enough while every edit was a field on a tile. Moving a building
// is not: it repoints roughly a dozen rows that name the facade (the front door, the
// utility generator, every interior tile's anchor), and it has to be able to SEE what
// is standing on the cell it would land on — a streetlight sealed inside a facade is
// a defect nothing else would report. The second group is read for that check and to
// repoint; nothing else in this tool writes them.
//
// `power_zones` is deliberately absent from both. Its id IS the zone id and its row
// is a fact about the cell, so it must not travel with a building — see the note at
// the end of planMove.
const TABLES = [
  'zones', 'maps', 'regions', 'connections', 'doors', 'districts',
  // `enemies` is here to be READ, not written — the threat view needs an enemy's
  // hp and swing to say how dangerous a tile is, and the Studio does not edit
  // monsters. It is in the tree rather than read per-request so 120 files are
  // parsed once instead of on every pan.
  'enemies',
  'furniture', 'npcs', 'generators', 'security_devices', 'zone_spawns',
  // `windows` was here until a window became a property of the room (0d228c79c)
  // and `SCHEMA_SQL` dropped the table. Nothing repointed this list, so the
  // Studio died on its own boot with an ENOENT scandir naming a directory git
  // had correctly deleted.
  'job_boards', 'media_cameras', 'media_channels', 'npc_residences', 'aa_sites',
];
const tree = {};
let palette = null;
let derived = null;   // { render, edges } — invalidated on every write

// What the tree believes each file looked like when it last saw it: "<table>/<id>"
// → mtimeMs+size. This is what turns "the tree needs a restart after a git pull"
// from a silent data loss into an error — see conflictOf().
const stamps = new Map();
const rowPath = (table, id) => join(CONTENT_DIR, table, `${id}.json`);
const stampOf = (s) => `${s.mtimeMs}:${s.size}`;
// A file this process has deliberately removed. Absence has to be a STAMP VALUE
// rather than a missing entry, or conflictOf cannot tell "I deleted this" from
// "somebody deleted this behind my back" — and a tombstoned row would report a
// conflict against its own correct state on every undo.
const ABSENT = 'absent';

// ── The lint tree ────────────────────────────────────────────────────────────
// THE WHOLE OF content/, PARSED, KEPT, AND PATCHED — not re-read.
//
// The badge lints on every mutation, and a lint was `readContentTree()`: readFileSync
// + JSON.parse across all 37,242 files, 14.9 s of it, synchronous. Synchronous is the
// part that hurt. Node is one thread, so for those 15 s the Studio answered NOTHING —
// the next paint was not slow, it was not parsed. Painting felt like a tool that
// hangs for twenty seconds a tile, and the paint itself was 0.35 s.
//
// The rules are not the cost: every check in lint.mjs put together is ~0.8 s against
// 14.9 s to read the tree they run on. So the tree is read ONCE and then kept, and
// `writeRow` — the one funnel every Studio write already goes through, for the same
// reason the journal hangs off it — patches the row it just wrote. A lint after the
// first is rules-only.
//
// ⚠ IT IS THE WHOLE TREE, NOT `tree`. The obvious move is to lint the rows the Studio
// already holds in memory, and it is wrong: `TABLES` is 19 tables of 37, and half the
// lint is cross-table FK checks. A tree missing `items` does not skip item rules, it
// reports every zone referencing an item as pointing at nothing. This is a SECOND,
// complete tree that exists to be linted.
//
// It is deliberately lazy: paying 15 s at boot would move the freeze rather than
// remove it, and a session that never lints never pays it at all.
let lintTree = null;
const lintTreeNow = () => (lintTree ||= readContentTree(CONTENT_DIR));

// Keep the cached tree honest about a row this process just wrote. Called from
// writeRow, so there is no path that writes a file and forgets — which is the only
// property that makes a cache safe here. A table the lint tree has never been asked
// for (lintTree still null) needs nothing: the first read will see the new bytes.
function patchLintTree(table, id, obj) {
  if (!lintTree) return;
  const bucket = lintTree.entries.find(e => e.entry.table === table);
  if (!bucket) return;                       // a table outside the content registry
  const name = `${id}.json`;
  const at = bucket.files.findIndex(x => x.name === name);
  // `obj === null` is a REMOVAL — the row must leave the tree the lint reads, not
  // sit in it holding null, or every rule that walks a table trips over a file with
  // no data in it. The insert branch keeps the sort readContentTree established, so
  // a restored row lands back where it was rather than at the end.
  if (obj === null) { if (at >= 0) bucket.files.splice(at, 1); return; }
  if (at >= 0) { bucket.files[at].data = obj; return; }
  bucket.files.push({ name, path: rowPath(table, id), data: obj });
  bucket.files.sort((a, b) => a.name.localeCompare(b.name));
}

// What a tile is called. A pure-terrain file usually has no name: it goes by
// "<place> X:<x> Y:<y>" (derive.mjs terrainTileName), derived here rather than
// stored on the row, so moving a tile renames it and a save never writes it.
const zoneName = (z) => (z?.name && String(z.name).trim()) || terrainTileName(z, palette) || null;

function loadTree() {
  stamps.clear();
  for (const t of TABLES) {
    const dir = join(CONTENT_DIR, t);
    const rows = new Map();
    // A table in TABLES with no directory is a stale list, not missing content —
    // say which table, because a bare ENOENT stack out of readdirSync sends you
    // looking for a deleted folder instead of the line that still names it.
    if (!existsSync(dir)) {
      throw new Error(`studio: TABLES lists "${t}" but ${dir} does not exist — drop it from TABLES in serve.mjs, or the table is genuinely missing from content/.`);
    }
    for (const f of readdirSync(dir).filter(n => n.endsWith('.json'))) {
      const p = join(dir, f);
      const row = JSON.parse(readFileSync(p, 'utf8'));
      rows.set(row.id, row);
      stamps.set(`${t}/${row.id}`, stampOf(statSync(p)));
    }
    tree[t] = rows;
  }
  palette = readPalette();
  derived = null;
}

// ── Writing a row ────────────────────────────────────────────────────────────
// THE TREE IS READ ONCE, AND THAT IS ONLY SAFE IF A SAVE CAN TELL. The Studio is
// not the only writer of content/: a git pull writes it, sync-map-anchors.mjs
// writes it, the dev panel's save-hook writes it, and I write it by hand. Without
// this check a save did not merely serve stale data — it overwrote the file from a
// boot-time copy of the row, silently discarding whatever the other writer did.
//
// It is deliberately per-FILE and checked at write time rather than a global "is
// the tree stale" flag: the only question that matters is whether the bytes I am
// about to replace are the bytes I read.
async function conflictOf(table, id) {
  const key = `${table}/${id}`;
  const seen = stamps.get(key);
  if (!seen) return null;                       // never read it; nothing to lose
  let now;
  try { now = stampOf(await stat(rowPath(table, id))); }
  catch { now = ABSENT; }
  // Absent AND expected absent is agreement, not a conflict: this is a row the
  // Studio tombstoned, and an undo restoring it must not be refused for finding
  // exactly the state it left behind.
  if (now === seen) return null;
  if (now === ABSENT) return `content/${table}/${id}.json has been deleted since the Studio read it — restart the Studio`;
  if (seen === ABSENT) return `content/${table}/${id}.json is back on disk since the Studio deleted it `
    + '(a git checkout, another tab, or a hand restore). Undoing would discard it. Restart the Studio to pick it up.';
  return `content/${table}/${id}.json changed on disk since the Studio read it `
    + '(a git pull, another tab, sync-map-anchors, or a hand edit). Saving would discard that change. '
    + 'Restart the Studio to pick it up.';
}

// Write, then move into place. A plain writeFile can be interrupted mid-stream and
// leave truncated JSON on disk — and every reader of this tree does a bare
// JSON.parse, so a torn file is not a bad tile, it is a Studio (and an import)
// that will not boot until somebody finds it. rename(2) within a directory is
// atomic, so a reader sees either the old file or the new one.
async function writeRow(table, id, obj) {
  // The one funnel every write goes through, which is the only reason an undo can
  // be complete: the journal does not have to know what a paint stroke is, or that
  // saving a map rewrites 331 tiles. See the action log below.
  record(table, id, obj);
  const p = rowPath(table, id);
  const tmp = `${p}.tmp-${process.pid}`;
  await writeFile(tmp, canonicalJson(obj), 'utf8');
  await rename(tmp, p);
  stamps.set(`${table}/${id}`, stampOf(await stat(p)));
  // The lint's copy of this row, so the badge never re-reads 37,242 files to find
  // out what this line just did. Same funnel as the journal above, and for the same
  // reason: a write that skipped it would leave the badge answering about old bytes.
  patchLintTree(table, id, obj);
  // A saved name is a ref option somebody is about to pick from. The cache was
  // filled once at first use and never invalidated, so the zone picker and the
  // red NOT IN <table> flagging both went stale within a session.
  REF_CACHE.delete(table);
  REF_ID_CACHE.delete(table);
}

// ── The other funnel ─────────────────────────────────────────────────────────
// REMOVING A ROW IS A WRITE THAT HAPPENS TO LEAVE NOTHING, and it does exactly the
// bookkeeping writeRow does so the journal, the caches and the lint tree cannot tell
// the two apart. `null` is a first-class SIDE of a journal entry: an entry whose
// `after` is null is a deletion, and one whose `before` is null is a creation —
// which is precisely what undoing a deletion is.
//
// ⚠ RECORD BEFORE THE TREE DROP. `record` reads the `before` side out of
// `tree[table]`, so removing the row first makes `before` null and the undo restores
// nothing — silently, because an entry with two null sides reads as a no-op rather
// than as lost content.
//
// The journal holds 20 actions; the real backstop is git. Content files are tracked,
// so `git checkout -- <path>` restores one long after the log has forgotten it, and
// the import's deletion pass is git-diff-driven — so a removal here reaches prod
// through an ordinary push with no pipeline work at all.
async function deleteRow(table, id) {
  record(table, id, null);
  await unlink(rowPath(table, id)).catch(() => {});   // already gone is the state we wanted
  tree[table]?.delete(id);
  stamps.set(`${table}/${id}`, ABSENT);
  patchLintTree(table, id, null);
  REF_CACHE.delete(table);
  REF_ID_CACHE.delete(table);
}

// ── What a surface can carry ─────────────────────────────────────────────────
// ⚠ MODULE SCOPE, not inside the request handler. These are read by the paint route,
// which sits ABOVE them in that handler's body — a `const` declared after it there is
// in the temporal dead zone at request time and throws
// "Cannot access 'terrainCarriesStreet' before initialization" on the first paint.
//
// A street light needs a STREET, and which terrains are streets is authored in the
// palette (`props.frontage` — today, `road` alone) rather than listed here. That is
// the same field a building's door already consults to decide whether it can open
// onto a tile, so "somewhere a facade could front onto" and "somewhere a street light
// belongs" stay one idea with one answer.
//
// Clearing terrain entirely counts as not carrying: a tile handed back to the palette
// is no longer a road, and its lights are no more justified than they would be on
// grass.
const terrainCarriesStreet = (t) => !!(t && palette?.terrains?.[t]?.props?.frontage);

// The street furniture standing on one tile. Walks the table rather than keeping an
// index: furniture is ~1,600 rows and a paint stroke asks this once per tile, which
// is cheaper than an index another writer could leave stale — the mistake the zone
// caches exist to warn about.
function streetFurnitureIn(zoneId) {
  const out = [];
  for (const fu of tree.furniture.values()) {
    if (fu.zone_id === zoneId && fu.light_type === 'streetlight') out.push(fu);
  }
  return out;
}

// ── The action log ───────────────────────────────────────────────────────────
// UNDO IS A FILE OPERATION, SO IT LIVES HERE. The obvious place to put Ctrl+Z is
// the client — it knows what you just did — and it would be wrong in both
// directions. It does not know what else the server wrote (saving a map pushes
// the anchor onto every tile; painting one road re-derives four more), and it
// does not survive a reload, while the files it would be apologising for do.
//
// So an action is recorded where the writes happen: every mutation runs inside
// action(), writeRow() reports each file it touches, and the entry keeps the
// WHOLE ROW from both sides — before as the tree held it, after as it was
// written. Undo is then not a reverse-operation ("un-paint", "un-assign", each
// its own inverse to get wrong) but the same write in the other direction.
//
// LIFO, and that is load-bearing. Undoing only the newest entry is what makes it
// sound without a dependency graph: the newest action is, by construction, the
// last writer of every file it touched. A file somebody ELSE wrote in the
// meantime is caught by the same conflictOf() a save is — an undo refuses whole
// rather than reverting half.
const JOURNAL_MAX = 20;
const applied = [];        // oldest → newest; the actions currently in effect
const undoneStack = [];    // index 0 is the newest action undone; redo pops the tail
let seqNo = 0;
let recording = null;

function record(table, id, after) {
  if (!recording) return;
  const key = `${table}/${id}`;
  const seen = recording.files.get(key);
  // One entry per file per action: the first `before` is the state to go back to,
  // and the last `after` is what actually ended up on disk. A stroke that paints
  // the same tile twice is still one thing you did once.
  if (seen) { seen.after = after; return; }
  recording.files.set(key, { table, id, before: tree[table]?.get(id) ?? null, after });
}

// One request is one entry, however many files it turns into. Committed on the way
// out even if the handler reported errors, because a partly-completed paint stroke
// wrote real files and the whole point is to be able to take them back.
async function action(label, fn) {
  if (recording) return fn();   // a nested write joins the action already open
  recording = { label, files: new Map() };
  try {
    return await fn();
  } finally {
    const rec = recording;
    recording = null;
    if (rec.files.size) {
      applied.push({ seq: ++seqNo, at: Date.now(), label: rec.label, files: [...rec.files.values()] });
      undoneStack.length = 0;   // a new action abandons the redo branch, as everywhere
      while (applied.length > JOURNAL_MAX) applied.shift();
    }
  }
}

const publicEntry = (e, undone) => ({
  seq: e.seq, at: e.at, label: e.label, files: e.files.length, undone,
  detail: e.files.slice(0, 8).map(f => f.id).join(', ')
    + (e.files.length > 8 ? `, +${e.files.length - 8} more` : ''),
});
// Newest first in both lists, so the client can concatenate them into one column
// that reads down through time: undone at the top, in effect below.
const journalView = () => ({
  entries: applied.map(e => publicEntry(e, false)).reverse(),
  undone: undoneStack.map(e => publicEntry(e, true)),
  max: JOURNAL_MAX,
});

// Which maps and tiles an entry is about, so the client can go and LOOK at what it
// just took back rather than reporting it into a canvas showing somewhere else.
function touchedBy(entry) {
  const maps = new Set(), zones = [], districts = [];
  for (const f of entry.files) {
    const row = f.before || f.after;
    if (f.table === 'zones') { zones.push(f.id); if (row?.map_id) maps.add(row.map_id); }
    else if (f.table === 'maps') maps.add(f.id);
    else if (f.table === 'districts') districts.push(f.id);
  }
  return { maps: [...maps], zones, districts };
}

// Rewrite every file in an entry to one side of itself. Validation is deliberately
// NOT re-run: this content was on disk, written through the same gate, and refusing
// to restore it because a rule tightened since would leave the tree in the state
// nobody asked for. What IS checked is that the bytes being replaced are the bytes
// this entry left — otherwise an undo silently discards a git pull.
async function applyEntry(entry, side) {
  const objections = [];
  for (const f of entry.files) {
    const conflict = await conflictOf(f.table, f.id);
    if (conflict) objections.push(conflict);
    // A null side is MEANINGFUL — it is the absence a deletion leaves, and reverting
    // to it is how a creation is taken back. What is not meaningful is an entry with
    // nothing on either side: that is a row that never existed and still doesn't, so
    // there is no state to move it to.
    if (f.before === null && f.after === null) {
      objections.push(`content/${f.table}/${f.id}.json has no state on either side of this action — nothing to revert to`);
    }
  }
  if (objections.length) {
    return { ok: false, errors: [
      `nothing was written — ${objections.length} objection(s) to reverting ${entry.files.length} file(s):`,
      ...objections,
    ] };
  }
  for (const f of entry.files) {
    // recording is null here: an undo is not an action. Restoring a deleted row goes
    // through writeRow like any other write, which is why undoing a deletion needs no
    // path of its own — it is the same rewrite in the other direction, exactly as the
    // journal's whole design intends.
    if (f[side] === null) await deleteRow(f.table, f.id);
    else {
      await writeRow(f.table, f.id, f[side]);
      tree[f.table].set(f.id, f[side]);
    }
  }
  // AS IF IT WERE A FRESH PAINT. derive is whole-map by contract (§7.2) — a
  // building's marker depends on every other building and a road's connector on its
  // neighbours — so the cache is dropped rather than patched, and the next read
  // re-derives the world from the files that now exist. There is no "undo path"
  // through the renderer to get subtly wrong.
  derived = null;
  return { ok: true, entry: publicEntry(entry, side === 'before'), touched: touchedBy(entry) };
}

// The registry's omitWhenNull, per table, read rather than retyped.
const OMIT_WHEN_NULL = new Map(contentEntries()
  .filter(e => Array.isArray(e.omitWhenNull) && e.omitWhenNull.length)
  .map(e => [e.table, new Set(e.omitWhenNull)]));

// An absent-by-default column is written by ABSENCE. A present null is the bug the
// rule exists to catch, and an empty string from a text input is the same
// statement typed differently.
function cleanRow(table, row) {
  const omit = OMIT_WHEN_NULL.get(table) || new Set();
  const clean = {};
  for (const [k, v] of Object.entries(row)) {
    if (omit.has(k)) {
      const blank = v == null || (typeof v === 'string' && v.trim() === '');
      if (blank) continue;
      clean[k] = typeof v === 'string' ? v.trim() : v;
      continue;
    }
    clean[k] = v;
  }
  return clean;
}

// Whole-map, because derive is whole-map (§7.2) — a building's marker depends on
// every other building, so there is no correct per-tile recompute. 5,788 tiles is
// a few milliseconds; the cache exists so a paint stroke doesn't pay it per tile.
function world() {
  if (!derived) {
    const zones = [...tree.zones.values()];
    derived = deriveWorld({
      zones,
      regions: [...tree.regions.values()],
      connections: [...tree.connections.values()],
      palette,
    });
    derived.portals = indexPortals(derived.edges);
  }
  return derived;
}

// WHY this tile draws what it draws — from derive's own precedence, never a second
// copy of it here. The canvas badges an authored pin and the inspector explains it,
// including when a pin has gone stale against the lanes painted since (§7.7).
function provOf(zone) {
  if (!zone) return { source: null, name: null, implied: null };
  const spec = world().render.get(zone.id)?.spec;
  return featureProvenance(zone, spec?.auto_tile ?? null, autoTileFamily(zone, palette), spec?.span ?? null);
}

// The four tiles orthogonally touching this one, on its own map and floor. The
// coordinate index hangs off the derive cache so it is rebuilt exactly when that
// is — a paint stroke is many tiles and one derive, and this must not be the thing
// that makes it many scans of 5,788 files.
const ORTHO = [[0, -1], [1, 0], [0, 1], [-1, 0]];
function coordIndex() {
  const w = world();
  if (!w.byCellId) {
    const m = new Map();
    for (const z of tree.zones.values()) {
      if (z.grid_x == null || z.grid_y == null) continue;
      m.set(gridKey(z.map_id, z.grid_x, z.grid_y, z.grid_z), z.id);
    }
    w.byCellId = m;
  }
  return w.byCellId;
}
function orthoNeighbours(id) {
  const z = tree.zones.get(id);
  if (!z || z.grid_x == null || z.grid_y == null) return [];
  const at = coordIndex();
  return ORTHO
    .map(([dx, dy]) => at.get(gridKey(z.map_id, z.grid_x + dx, z.grid_y + dy, z.grid_z)))
    .filter(Boolean);
}

// ── Portals: the seams between maps ──────────────────────────────────────────
// A warp is not a special kind of tile. It is an edge whose two ends are on
// different maps — which is exactly what projectEdges already decides and labels
// `kind: 'portal'` (§7.5). Reading it from there instead of asking "does this
// look like a front door" is what makes the marking complete: the 150 seams the
// tool draws are the 150 rows the build writes into `zone_edges`, so a facade, a
// bunker hatch, an elevator shaft and a connection authored tomorrow all appear
// here without this file knowing what any of those are.
//
// Both ends are indexed, because a seam is a fact about two tiles and the map you
// happen to be looking at might be the far one. `twoWay` is resolved here rather
// than in the client so a one-way drop is visibly a one-way drop.
function indexPortals(edges) {
  const idx = new Map();
  const bag = (id) => { if (!idx.has(id)) idx.set(id, { out: [], in: [] }); return idx.get(id); };
  const pairs = new Set();
  for (const e of edges) if (e.kind === 'portal') pairs.add(`${e.from_zone}|${e.to_zone}`);
  for (const e of edges) {
    if (e.kind !== 'portal') continue;
    const twoWay = pairs.has(`${e.to_zone}|${e.from_zone}`);
    bag(e.from_zone).out.push({ ...e, twoWay });
    bag(e.to_zone).in.push({ ...e, twoWay });
  }
  return idx;
}

// The far end of a seam, resolved far enough to label it AND to land on it: the
// client must never have to load the other map to find out where it would go.
// `map: null` is a real answer and stays visible — 12 of the 150 lead to a tile
// filed on no map at all (the Echelon suite's bathroom, Solenne's apartments),
// which the build calls a portal because it crosses a map boundary in the only
// sense it can measure. Saying so is more useful than hiding it.
function farEnd(zoneId, mapNames) {
  const z = tree.zones.get(zoneId);
  if (!z) return null;
  return {
    zone: zoneId,
    name: zoneName(z),
    map: z.map_id ?? null,
    mapName: z.map_id ? (mapNames.get(z.map_id) || z.map_id) : null,
    x: z.grid_x ?? null, y: z.grid_y ?? null, z: z.grid_z ?? 0,
  };
}

// Every seam touching one map, keyed by the tile on THIS side. An inbound edge
// that mirrors an outbound one is dropped — 148 of 150 are two-way, and listing
// both halves would double every entry to say the same thing twice.
function portalsOnMap(mapId, mapNames) {
  const { portals } = world();
  const out = {};
  for (const z of tree.zones.values()) {
    if (z.map_id !== mapId) continue;
    const p = portals.get(z.id);
    if (!p) continue;
    const list = [];
    for (const e of p.out) {
      list.push({ way: 'out', dir: e.direction, twoWay: e.twoWay, connection_id: e.connection_id, far: farEnd(e.to_zone, mapNames) });
    }
    for (const e of p.in) {
      if (e.twoWay) continue;   // the outbound entry above already says it
      list.push({ way: 'in', dir: e.direction, twoWay: false, connection_id: e.connection_id, far: farEnd(e.from_zone, mapNames) });
    }
    const usable = list.filter(e => e.far);
    if (usable.length) out[z.id] = usable;
  }
  return out;
}

// ── Exits: every step out of ONE tile ────────────────────────────────────────
// The portal index above answers a question about a MAP — which of its tiles are
// doors to somewhere else. This answers the other one, asked of a single tile:
// everything you could type standing here and where each lands. It draws from
// the same `derived.edges`, so a grid step, an authored link and a portal are
// all here and none of them had to be recognised — a player typing `up` does not
// care which of the three produced the step, and neither does this.
//
// PER TILE, ON DEMAND, and that is the whole reason it is not folded into
// /api/world: the world map is 5,439 tiles carrying ~20,000 edges, and resolving
// every far end for all of them would be megabytes shipped on every map load to
// answer a question only the selected tile is asking. One tile's answer is four
// or five rows.
//
// The index hangs off the derive cache for the same reason coordIndex does — it
// is rebuilt exactly when the edges are, so a paint stroke can never leave the
// inspector describing exits that moved.
function edgeIndex() {
  const w = world();
  if (!w.byEdgeEnd) {
    const out = new Map(), into = new Map(), pairs = new Set();
    const bag = (m, k) => { if (!m.has(k)) m.set(k, []); return m.get(k); };
    for (const e of w.edges) {
      bag(out, e.from_zone).push(e);
      bag(into, e.to_zone).push(e);
      pairs.add(`${e.from_zone}|${e.to_zone}`);
    }
    w.byEdgeEnd = { out, into, pairs };
  }
  return w.byEdgeEnd;
}

// Reading order, not alphabetical: the compass first because that is how the
// canvas is read, then the ones with no side at all. A direction nothing here
// knows about sorts last rather than being dropped.
const DIR_ORDER = ['north', 'east', 'south', 'west', 'up', 'down', 'in', 'out',
  'northeast', 'southeast', 'southwest', 'northwest'];
const dirRank = (d) => { const i = DIR_ORDER.indexOf(d); return i < 0 ? DIR_ORDER.length : i; };

// `twoWay` is a fact about the PAIR, not about a direction — the same rule
// indexPortals uses. A stairwell whose `up` is answered by a `down` is two-way;
// a chute you drop through is not, and says so.
function exitsOf(zoneId, mapNames) {
  const { out, into, pairs } = edgeIndex();
  const list = [];
  for (const e of out.get(zoneId) || []) {
    list.push({ way: 'out', dir: e.direction, kind: e.kind, twoWay: pairs.has(`${e.to_zone}|${zoneId}`),
      connection_id: e.connection_id, far: farEnd(e.to_zone, mapNames) });
  }
  // Something that leads HERE and cannot be walked back is still a fact about
  // this tile — usually the more surprising one. The mirrored half of an
  // ordinary two-way step is dropped: the outbound row above already said it.
  for (const e of into.get(zoneId) || []) {
    if (pairs.has(`${zoneId}|${e.from_zone}`)) continue;
    list.push({ way: 'in', dir: e.direction, kind: e.kind, twoWay: false,
      connection_id: e.connection_id, far: farEnd(e.from_zone, mapNames) });
  }
  return list.filter(e => e.far).sort((a, b) => dirRank(a.dir) - dirRank(b.dir)
    || String(a.far.name || '').localeCompare(String(b.far.name || '')));
}

// The derived name of every map, which is what a far end is labelled with. The
// derivation is deriveMapName's, never a second copy of it — see /api/world.
function mapNameIndex() {
  const idx = zoneIndex();
  return new Map([...tree.maps.values()].map(m => [m.id, deriveMapName(m, idx) || m.id]));
}

// ── Reference targets, for the `ref` shape (§10.1) ───────────────────────────
// The Studio's job ends at "this tile points at that table": it offers a picker
// and complains when a reference does not resolve. It does NOT create the target
// — a loot table or an audio theme is somebody else's entity.
const REF_CACHE = new Map();
// The zone-icon assets are a DIRECTORY OF SVGs, not a content table — but the picker
// wants the same shape a ref gives it, so the catalog names `zone_icons` as a refTable
// and this supplies the rows. Grouped by family in the label so a 100-entry list reads
// as "roads / buildings / runways / one-offs" rather than an alphabet soup.
function iconOptions() {
  const family = (n) => /^road_/.test(n) ? 'road' : /^bldg_/.test(n) ? 'building'
    : /^runway_/.test(n) ? 'runway' : /^cliff_/.test(n) ? 'cliff' : 'other';
  return (assetRefIds('zone_icons') || [])
    .map(id => ({ id, name: `${family(id)} · ${id}` }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function refOptions(table) {
  if (REF_CACHE.has(table)) return REF_CACHE.get(table);
  if (table === 'zone_icons') { const o = iconOptions(); REF_CACHE.set(table, o); return o; }
  let out = [];
  // A TABLE THIS SERVER ALREADY HOLDS IS NOT READ OFF DISK AGAIN. `tree` is the
  // authoritative in-memory copy — writeRow keeps it and the files in step — so
  // re-globbing content/zones/ here read 5,841 files to answer a question the
  // process could already answer. It cost ~850ms, and validateZone asks it once
  // per ref column per tile, which is what made a five-tile stroke take seconds.
  const held = tree[table];
  if (held) {
    out = [...held.values()].map(row => ({ id: row.id, name: row.name ?? row.title ?? null }));
  } else {
    try {
      const dir = join(CONTENT_DIR, table);
      out = readdirSync(dir).filter(n => n.endsWith('.json')).map(n => {
        const row = JSON.parse(readFileSync(join(dir, n), 'utf8'));
        return { id: row.id, name: row.name ?? row.title ?? null };
      });
    } catch { out = []; }
  }
  out.sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id)));
  REF_CACHE.set(table, out);
  return out;
}

// Validation asks "does this id exist", never "what are the options" — and the
// sorted array it used to scan with .some() is the wrong shape for that question
// at 5,841 rows. Same cache key, same invalidation, one Set built per table.
const REF_ID_CACHE = new Map();
function refHas(table, id) {
  let set = REF_ID_CACHE.get(table);
  if (!set) {
    // Straight off the in-memory table where there is one, so a paint stroke —
    // which drops this cache per tile it writes — does not pay a 5,841-row
    // localeCompare sort it has no use for.
    set = tree[table] ? new Set(tree[table].keys()) : new Set(refOptions(table).map(o => o.id));
    REF_ID_CACHE.set(table, set);
  }
  return set.has(id);
}

// ── Validation: the Studio cannot author what the deploy gate would reject ───
const ZONE_COLS = schemaColumnsOf('zones');
// `mapForAnchor` is the map to hold this tile's anchor against. It defaults to the
// one in the tree, and saveMap passes the map it is ABOUT to write: the anchor push
// validates every tile before writing anything, so at that moment the tree still
// holds the old map and every planned tile would look wrong against it. (The old
// code avoided this by writing the map first and validating tiles afterwards —
// which is precisely how a half-applied push became possible.)
function validateZone(row, mapForAnchor = undefined) {
  const errors = [];
  if (!row?.id) errors.push('no id');
  for (const k of Object.keys(row || {})) {
    if (ZONE_COLS.size && !ZONE_COLS.has(k)) errors.push(`"${k}" is not a column of zones`);
  }
  const cols = validateZoneColumns(row);
  errors.push(...cols.badShape.map(s => `column shape — ${s}`));
  const tags = validateTags(row.flags || {}, 'zone');
  errors.push(...tags.unknown.map(k => `flag "${k}" is not in the field catalog`));
  errors.push(...tags.badShape.map(s => `flag shape — ${s}`));
  // A ref that doesn't resolve is inert in the game and invisible in review —
  // the one thing §10.1 asks this tool to refuse rather than silently accept.
  for (const [col, def] of Object.entries(zoneColumnCatalog())) {
    const v = row[col];
    if (v == null || v === '' || !def.refTable) continue;
    if (!refHas(def.refTable, v)) errors.push(`${col}="${v}" is not a row of ${def.refTable}`);
  }
  // The map owns the anchor. A tile on a map does not get to disagree with it —
  // that is a content:lint ERROR, and the Studio's whole point is that you find
  // that out here rather than at push time. Change it on the map, not the tile.
  const map = mapForAnchor !== undefined ? mapForAnchor : (row?.map_id ? tree.maps.get(row.map_id) : null);
  if (map) {
    const want = expectedAnchor(map);
    if ((row.parent_zone ?? null) !== want) {
      errors.push(`parent_zone is owned by map ${map.id} (anchored on "${want ?? 'nothing'}") — edit the map, not the tile`);
    }
    const wez = row.flags?.world_exit_zone ?? null;
    if (want != null && !row.flags?.facade && wez != null && wez !== want) {
      errors.push(`flags.world_exit_zone="${wez}" disagrees with map ${map.id}'s anchor "${want}" — edit the map, not the tile`);
    }
  }
  return errors;
}

async function saveZone(row) {
  const errors = validateZone(row);
  if (errors.length) return { ok: false, errors };
  const conflict = await conflictOf('zones', row.id);
  if (conflict) return { ok: false, errors: [conflict] };
  const clean = cleanRow('zones', row);
  // A blank name, or one that only restates the derived "<place> X:<x> Y:<y>",
  // is no name: the tile goes by what it is and where it is.
  const derivedName = terrainTileName(clean, palette);
  if (derivedName && (!String(clean.name ?? '').trim() || clean.name === derivedName)) delete clean.name;
  await writeRow('zones', row.id, clean);
  tree.zones.set(row.id, clean);
  derived = null;
  return { ok: true };
}

// ── Maps: the properties a whole map owns ────────────────────────────────────
// A map hangs off one world tile, and `parent_zone_id` is the ONLY place that is
// decided. Editing it here pushes the new anchor onto every tile on the map in
// the same action, because the alternative — 331 tiles each holding their own
// opinion — is what put Halcyon's Elevator inside its own lobby and left three
// utility rooms pointing at where their building used to stand.
//
// Its name works the same way: omit it and the map is named after the building
// it hangs off, so a rename has one home instead of two.
const MAP_COLS = schemaColumnsOf('maps');
const zoneIndex = () => new Map([...tree.zones.values()].map(z => [z.id, z]));

function mapView(m) {
  const zones = [...tree.zones.values()].filter(z => z.map_id === m.id);
  const idx = zoneIndex();
  const anchor = expectedAnchor(m);
  return {
    map: m,
    // What the list shows and the build will store. Authored wins; otherwise the
    // facade's building_name — the same call content:import makes.
    resolvedName: deriveMapName(m, idx),
    derivedName: deriveMapName({ ...m, name: null }, idx),
    nameIsAuthored: !!(typeof m.name === 'string' && m.name.trim()),
    tiles: zones.length,
    // Offered as the entry-zone picker: an entry zone that isn't on the map is a
    // dive that lands nowhere, which plugins/zone-validator already reports.
    zonesOnMap: zones.map(z => ({ id: z.id, name: zoneName(z) })).sort((a, b) =>
      String(a.name || a.id).localeCompare(String(b.name || b.id))),
    // How many tiles a save would rewrite — shown before you commit to it.
    drifted: zones.filter(z => applyAnchor(z, m) !== z).length,
    anchor,
  };
}

// `idx` is the zone index to resolve the derived name against. It defaults to the
// tree's, and a plan passes one with its own pending rows merged in: a move repoints
// this map at the tile that is ABOUT to become the facade, and against the stale tree
// that tile is still plain ground carrying no building_name — so the map would be
// refused for having no derivable name at the exact moment it grew one.
function validateMap(row, idx = zoneIndex()) {
  const errors = [];
  if (!row?.id) errors.push('no id');
  for (const k of Object.keys(row || {})) {
    if (MAP_COLS.size && !MAP_COLS.has(k)) errors.push(`"${k}" is not a column of maps`);
  }
  for (const k of ['parent_zone_id', 'entry_zone_id']) {
    const v = row[k];
    if (v == null || v === '') continue;
    if (!tree.zones.has(v)) errors.push(`${k}="${v}" is not a row of zones`);
  }
  if (row.entry_zone_id && tree.zones.has(row.entry_zone_id)
      && tree.zones.get(row.entry_zone_id).map_id !== row.id) {
    errors.push(`entry_zone_id="${row.entry_zone_id}" is on map ${tree.zones.get(row.entry_zone_id).map_id}, not this one — a dive would land off the map`);
  }
  // `name` is NOT NULL in the schema and absent-by-default in the file: omitting
  // it is a statement ("name me after my building"), and it has to resolve.
  if (!deriveMapName(row, idx)) {
    errors.push('no name, and none derivable — this map\'s parent zone carries no building_name. Type a name.');
  }
  return errors;
}

// SAVING A MAP IS ONE ACTION ACROSS MANY FILES, so it either happens or it does
// not. It used to write the map, then push the anchor tile by tile, and report
// `{ok: true, pushed, failed}` with HTTP 200 when tiles had failed — so the client
// printed "Saved." over a half-applied push, and the half that landed was whichever
// tiles happened to sort first. A pre-existing uncatalogued flag on one tile was
// enough to trigger it, because the push re-validates the whole row.
//
// So every row is validated and conflict-checked BEFORE anything is written, and
// any objection refuses the whole save with nothing touched. That removes the
// realistic partial failure entirely rather than reporting it.
//
// Honest about what remains: N renames are not one atomic operation, so a crash
// between them still leaves some tiles pushed. Each file is individually complete
// (writeRow renames into place), content:lint errors on any tile that disagrees
// with its map, and sync-map-anchors.mjs repairs it idempotently. A journal to
// close that last gap would be more machinery than the failure deserves.
async function saveMap(row) {
  const errors = validateMap(row);
  if (errors.length) return { ok: false, errors };
  const clean = cleanRow('maps', row);

  // What the push would rewrite. A tile already carrying the anchor comes back by
  // identity, so a map whose geometry didn't move plans no writes at all.
  const plan = [];
  for (const z of [...tree.zones.values()].filter(z => z.map_id === row.id)) {
    const next = applyAnchor(z, clean);
    if (next !== z) plan.push(next);
  }

  const objections = [];
  for (const next of plan) {
    const bad = validateZone(next, clean);   // against the map being written, not the stale one
    if (bad.length) objections.push(`${next.id}: ${bad.join('; ')}`);
  }
  for (const [table, id] of [['maps', row.id], ...plan.map(z => ['zones', z.id])]) {
    const conflict = await conflictOf(table, id);
    if (conflict) objections.push(conflict);
  }
  if (objections.length) {
    return { ok: false, errors: [
      `nothing was written — ${objections.length} objection(s) to a save that would have touched ${plan.length + 1} file(s):`,
      ...objections,
    ] };
  }

  await writeRow('maps', row.id, clean);
  tree.maps.set(row.id, clean);
  const pushed = [];
  for (const next of plan) {
    const written = cleanRow('zones', next);
    await writeRow('zones', next.id, written);
    tree.zones.set(next.id, written);
    pushed.push(next.id);
  }
  derived = null;
  return { ok: true, pushed };
}

// ── Districts: the neighbourhood a tile reads as ─────────────────────────────
// A district is not a shape on the map — it is a property every tile claims, and
// until now the only way to claim it was to type a key into a text box on one tile
// at a time, with nothing checking the key was real. So the districts get a VIEW:
// the same canvas, tinted by membership, with the list on the left and a brush.
//
// Resolution mirrors the engine's districtFor(), minus one rung. The engine falls
// back to `hazard` for a tile with lethal danger, and danger is computed from live
// world state the Studio has no access to (and no business simulating). So a tile
// with no district resolves here as UNASSIGNED rather than guessing — which is the
// honest answer for an editor anyway: "nothing says what this is" is the thing you
// want to see on the map, not a fallback painted over it.
const DISTRICT_COLS = schemaColumnsOf('districts');
const FALLBACK_DISTRICT = 'residential';

function prefixIndex() {
  const idx = new Map();
  for (const d of tree.districts.values()) {
    for (const p of Array.isArray(d.prefixes) ? d.prefixes : []) idx.set(p, d.id);
  }
  return idx;
}

// region id → the district that's its default (`regions` on the district row).
function regionIndex() {
  const idx = new Map();
  for (const d of tree.districts.values()) {
    for (const r of Array.isArray(d.regions) ? d.regions : []) idx.set(r, d.id);
  }
  return idx;
}

// → { id, source } — 'authored' (flags.district), 'prefix' (legacy id rung),
// 'region' (its region's default), or null/'none'. The source is half the point: it says
// whether a tile is where it is because somebody put it there, or because its id happens
// to start with 'slag'.
function districtOfZone(zone, prefixes, regions) {
  const authored = zone?.flags?.district;
  if (authored && tree.districts.has(authored)) return { id: authored, source: 'authored' };
  // An authored key naming no district is a defect, not an assignment — surfaced
  // rather than silently falling through to the prefix rung.
  if (authored) return { id: authored, source: 'unknown' };
  const p = (zone?.id || '').match(/^zone_([a-z0-9]+)/)?.[1] || '';
  const byPrefix = prefixes.get(p);
  if (byPrefix) return { id: byPrefix, source: 'prefix' };
  const byRegion = regions.get(zone?.flags?.region_id);
  if (byRegion) return { id: byRegion, source: 'region' };
  return { id: null, source: 'none' };
}

function districtsView() {
  const prefixes = prefixIndex(), regions = regionIndex();
  const counts = new Map();
  let unassigned = 0;
  const unknown = new Map();
  for (const z of tree.zones.values()) {
    const d = districtOfZone(z, prefixes, regions);
    if (d.source === 'none') { unassigned++; continue; }
    if (d.source === 'unknown') { unknown.set(d.id, (unknown.get(d.id) || 0) + 1); continue; }
    const c = counts.get(d.id) || { authored: 0, prefix: 0, region: 0 };
    c[d.source]++;
    counts.set(d.id, c);
  }
  const rows = [...tree.districts.values()]
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.id).localeCompare(String(b.id)))
    .map(d => ({
      ...d,
      tiles: (counts.get(d.id)?.authored || 0) + (counts.get(d.id)?.prefix || 0) + (counts.get(d.id)?.region || 0),
      authoredTiles: counts.get(d.id)?.authored || 0,
      prefixTiles: counts.get(d.id)?.prefix || 0,
      regionTiles: counts.get(d.id)?.region || 0,
      // The engine's last rung before hazard. Worth stating on the one district
      // that silently absorbs every tile nobody classified.
      isFallback: d.id === FALLBACK_DISTRICT,
    }));
  return {
    districts: rows,
    unassigned,
    unknown: [...unknown].map(([id, n]) => ({ id, tiles: n })),
  };
}

// ── Threat: where the danger is ─────────────────────────────────────────────
// A THIRD VIEW OF THE SAME MAP, the way districts are a second one. It answers
// one question — where would this map hurt me, and how much — and it answers it
// with content that is authored somewhere else entirely: a spawn row names a zone
// and an enemy, and nothing about it says *here*. This is the join.
//
// Two rules shape what comes back:
//
//   1. INTERIORS FOLD ONTO THEIR DOOR. A room inside a building has no tile of its
//      own — it lives on the building's own map — so its spawns would be invisible
//      on the world map, which is the map you look at to ask this question. Every
//      spawn walks up through nested interior maps until it reaches a tile on the
//      map being drawn, and lands on that tile. A 4th-floor tenement mutant heats
//      the tenement's facade.
//   2. THE SCORE IS A ROLLUP, NOT A RANKING. It is deliberately crude — hp, swing,
//      accuracy, times how many stand up — because its whole job is to make one
//      tile redder than another. Nothing in the game reads it.

// Rough power of one enemy definition. Mirrors the dev panel's Spawn Map so the
// two tools do not disagree about which end of town is worse.
function enemyThreat(e) {
  if (!e) return 1;
  const weapon = Array.isArray(e.weapon) ? e.weapon : [];
  const dmg = weapon.reduce((n, c) => n + ((+c.min || 0) + (+c.max || 0)) / 2, 0);
  return Math.max(1, (+e.hp_max || 30) / 10 + dmg * 2 + (+e.hit || 0));
}

// The tile on `mapId` that this zone's spawns belong to, walking up through the
// maps that hang off buildings. Returns null when the chain leaves this map (the
// spawn is real, just somewhere else) — `placed` says whether it ever reached a
// tile at all, which is the difference between elsewhere and nowhere.
function tileFor(zone, mapId, idx) {
  const seen = new Set();
  let z = zone, placed = false;
  while (z && !seen.has(z.id)) {
    const onGrid = z.grid_x != null && z.grid_y != null;
    if (onGrid) placed = true;
    if (onGrid && z.map_id === mapId) return { tile: z, placed: true };
    seen.add(z.id);
    const parent = tree.maps.get(z.map_id)?.parent_zone_id;
    z = parent ? idx.get(parent) : null;
  }
  return { tile: null, placed };
}

function threatView(mapId) {
  const idx = zoneIndex();
  const spawnsByZone = new Map();
  for (const s of tree.zone_spawns.values()) {
    if (!spawnsByZone.has(s.zone_id)) spawnsByZone.set(s.zone_id, []);
    spawnsByZone.get(s.zone_id).push(s);
  }

  const tiles = {};            // tileId → { threat, spawns, entries[] }
  const enemies = new Map();   // enemyId → { id, name, threat, heads, spawns, top }
  const orphans = [];          // spawns on a zone that is nowhere on any grid
  let elsewhere = 0;           // spawns that resolve to a tile on some OTHER map

  for (const [zoneId, spawns] of spawnsByZone) {
    const zone = idx.get(zoneId);
    const where = zone ? tileFor(zone, mapId, idx) : { tile: null, placed: false };
    const rows = spawns.map(s => {
      const e = tree.enemies.get(s.enemy_id);
      const heads = Math.max(1, +s.max_count || 1);
      return {
        id: s.id, enemy_id: s.enemy_id,
        // A spawn naming an enemy that no longer exists spawns nothing in game.
        // It is listed under the id it names rather than dropped, because a
        // silent nothing is the state this view exists to make visible.
        name: e?.name || null, missing: !e,
        max_count: heads, respawn_seconds: s.respawn_seconds, spawn_weight: s.spawn_weight,
        threat: enemyThreat(e) * heads,
      };
    });
    if (!where.tile) {
      if (where.placed) elsewhere += rows.length;
      else orphans.push({ zone: { id: zoneId, name: zoneName(zone) }, spawns: rows });
      continue;
    }
    const t = where.tile;
    const bucket = tiles[t.id] || (tiles[t.id] = { threat: 0, spawns: 0, entries: [] });
    bucket.entries.push({
      zone: {
        id: zoneId, name: zone.name || zoneId,
        inside: zoneId !== t.id,          // folded up from an interior, not on the tile
        map: zone.map_id, mapName: deriveMapName(tree.maps.get(zone.map_id) || {}, idx) || zone.map_id,
      },
      spawns: rows,
    });
    bucket.spawns += rows.length;
    bucket.threat += rows.reduce((n, r) => n + r.threat, 0);

    for (const r of rows) {
      const cur = enemies.get(r.enemy_id)
        || { id: r.enemy_id, name: r.name, missing: r.missing, threat: 0, heads: 0, spawns: 0, top: null, topThreat: 0 };
      cur.threat += r.threat; cur.heads += r.max_count; cur.spawns++;
      // Where this enemy is thickest, so the list can take you there.
      if (r.threat > cur.topThreat) { cur.topThreat = r.threat; cur.top = t.id; }
      enemies.set(r.enemy_id, cur);
    }
  }

  const peak = Object.values(tiles).reduce((n, t) => Math.max(n, t.threat), 0);
  return {
    map: mapId,
    tiles,
    enemies: [...enemies.values()].sort((a, b) => b.threat - a.threat || String(a.name).localeCompare(String(b.name))),
    totals: {
      tiles: Object.keys(tiles).length,
      spawns: Object.values(tiles).reduce((n, t) => n + t.spawns, 0),
      peak, elsewhere, world: tree.zone_spawns.size,
    },
    orphans,
  };
}

function validateDistrict(row) {
  const errors = [];
  if (!row?.id) errors.push('no id');
  for (const k of Object.keys(row || {})) {
    if (DISTRICT_COLS.size && !DISTRICT_COLS.has(k)) errors.push(`"${k}" is not a column of districts`);
  }
  const cols = validateDistrictColumns(row);
  errors.push(...cols.badShape.map(s => `column shape — ${s}`));
  // NOT NULL in the schema, and player-facing: an unnamed district would render as
  // a blank neighbourhood in the room header.
  if (!String(row?.name ?? '').trim()) errors.push('name is required — it is what a player reads');
  // A landmark naming a dead zone is SHOWN, not refused. 11 of the 14 districts
  // that have one point at zones the legacy-world purge deleted, so refusing here
  // would mean this tool declining to save prose the deploy gate accepts — the one
  // thing §10 says it must never do. The ref control renders it red and says NOT IN
  // zones, and content:lint warns; fixing them is authoring work, not a save error.
  // Two halves of one sentence ("To the north, <skyline>."). One without the other
  // is a line that can never be built, which is not an error the game reports.
  if (row.landmark && !String(row.skyline ?? '').trim()) errors.push('landmark is set but skyline is empty — no line can be composed from half of it');
  if (row.skyline && !row.landmark) errors.push('skyline is set but no landmark zone — nothing to point at');
  for (const p of Array.isArray(row.prefixes) ? row.prefixes : []) {
    if (!/^[a-z0-9]+$/.test(p)) errors.push(`prefix "${p}" is not a zone-id prefix (lowercase letters and digits, no underscore)`);
    for (const other of tree.districts.values()) {
      if (other.id === row.id) continue;
      if ((other.prefixes || []).includes(p)) errors.push(`prefix "${p}" is already claimed by ${other.id}`);
    }
  }
  for (const r of Array.isArray(row.regions) ? row.regions : []) {
    if (!tree.regions.has(r)) errors.push(`region "${r}" is not a region`);
    for (const other of tree.districts.values()) {
      if (other.id !== row.id && (other.regions || []).includes(r)) errors.push(`region "${r}" already has ${other.id} as its default`);
    }
  }
  return errors;
}

async function saveDistrict(row) {
  const errors = validateDistrict(row);
  if (errors.length) return { ok: false, errors };
  const conflict = await conflictOf('districts', row.id);
  if (conflict) return { ok: false, errors: [conflict] };
  const clean = cleanRow('districts', row);
  // The two list columns are NOT NULL arrays in the schema, so an absent one is a
  // missing value rather than an omitted override — normalized, not dropped.
  for (const k of ['signature', 'prefixes']) clean[k] = Array.isArray(row[k]) ? row[k] : [];
  if (!clean.regions?.length) delete clean.regions;   // absent by default (registry omitWhenNull)
  await writeRow('districts', row.id, clean);
  tree.districts.set(row.id, clean);
  return { ok: true };
}

// Assignment is a paint stroke over flags.district. `district: null` clears the
// flag, which is how a tile is handed back to the legacy prefix rung (or to
// nothing) rather than being stuck in whatever it was last painted.
async function assignDistrict(ids, district) {
  const errors = [];
  const changed = {};
  if (district && !tree.districts.has(district)) return { errors: [`"${district}" is not a district`], changed };
  for (const id of ids) {
    const z = tree.zones.get(id);
    if (!z) { errors.push(`${id}: no such tile`); continue; }
    const flags = { ...(z.flags || {}) };
    if (district) flags.district = district; else delete flags.district;
    const next = { ...z, flags };
    const r = await saveZone(next);
    if (!r.ok) { errors.push(`${id}: ${r.errors.join('; ')}`); continue; }
    changed[id] = district || null;
  }
  return { errors, changed };
}

// ── Structural operations: moving and turning a building ─────────────────────
// The rules live in scripts/content/transform.mjs; this half is the gate they pass
// through. It is saveMap's shape, generalised: validate and conflict-check EVERY
// file the plan would touch, refuse the whole thing on any objection, and only then
// write — wrapped in one `action`, so a move that rewrote 80 files is one Ctrl+Z.
const TABLE_COLS = new Map();
const columnsFor = (table) => {
  if (!TABLE_COLS.has(table)) TABLE_COLS.set(table, schemaColumnsOf(table));
  return TABLE_COLS.get(table);
};

// zones and maps have real invariants and keep their own checkers. Everything else
// the plan touches is rewritten in ONE id-valued or direction-valued field, so the
// schema's column list is the whole of what can go wrong — and it is still read from
// the schema rather than trusted.
function validateRow(table, row, ctx) {
  if (table === 'zones') {
    return validateZone(row, ctx.maps.has(row.map_id) ? ctx.maps.get(row.map_id) : undefined);
  }
  if (table === 'maps') return validateMap(row, ctx.zones);
  const errors = [];
  if (!row?.id) errors.push('no id');
  const cols = columnsFor(table);
  for (const k of Object.keys(row || {})) {
    if (cols.size && !cols.has(k)) errors.push(`"${k}" is not a column of ${table}`);
  }
  return errors;
}

/** The plan's writes, cleaned and deduped — last write to a file wins, as on disk. */
function planFiles(plan) {
  const out = new Map();
  for (const w of plan.writes) out.set(`${w.table}/${w.id}`, { ...w, row: cleanRow(w.table, w.row) });
  return [...out.values()];
}

async function applyPlan(plan) {
  if (plan.errors.length) return { ok: false, errors: plan.errors };
  const files = planFiles(plan);

  // The plan's own pending rows, so each file is judged against the tree the write
  // is about to produce rather than the one it is replacing.
  const ctx = { maps: new Map(), zones: zoneIndex() };
  for (const f of files) {
    if (f.table === 'maps') ctx.maps.set(f.id, f.row);
    if (f.table === 'zones') ctx.zones.set(f.id, f.row);
  }

  const objections = [];
  for (const f of files) {
    if (!tree[f.table]) { objections.push(`${f.table} is not a table the Studio holds`); continue; }
    // The same rule every other route here keeps (spec §10.1): this tool edits
    // content, it does not bring it into existence. A plan naming a file that is not
    // there is a bug in the planner, not a file to create.
    if (!tree[f.table].has(f.id)) { objections.push(`content/${f.table}/${f.id}.json does not exist — the Studio does not create content files`); continue; }
    const bad = validateRow(f.table, f.row, ctx);
    if (bad.length) objections.push(`${f.table}/${f.id}: ${bad.join('; ')}`);
  }
  for (const f of files) {
    const conflict = await conflictOf(f.table, f.id);
    if (conflict) objections.push(conflict);
  }
  if (objections.length) {
    return { ok: false, errors: [
      `nothing was written — ${objections.length} objection(s) to a change that would have touched ${files.length} file(s):`,
      ...objections,
    ] };
  }

  for (const f of files) {
    await writeRow(f.table, f.id, f.row);
    tree[f.table].set(f.id, f.row);
  }
  derived = null;
  return { ok: true, files: files.map(f => `${f.table}/${f.id}`), warnings: plan.warnings };
}

/**
 * What arming the Move tool needs to draw an honest ghost without a round trip per
 * hover: which cells are already built on, and which have something standing on
 * them. Both lists are short (62 and 178 world-wide) and both are the CHEAP half of
 * the refusals — the authoritative answer is still the plan, on click.
 */
function moveArm(facadeId) {
  const b = buildingOf(tree, facadeId);
  if (b.error) return { error: b.error };
  const built = [], occupied = [];
  for (const z of tree.zones.values()) {
    if (z.map_id !== b.facade.map_id) continue;
    if (isBuildingish(z)) { built.push(z.id); continue; }
    if (attachmentsOf(tree, z.id).length) occupied.push(z.id);
  }
  return {
    facade: b.facade.id,
    name: b.facade.flags?.building_name || b.facade.name,
    entrance: b.facade.flags?.entrance ?? null,
    interior: b.interior.length,
    built, occupied,
  };
}

/** Which door sides this building could turn to, so the inspector can offer them. */
function turnOptions(facadeId) {
  const b = buildingOf(tree, facadeId);
  if (b.error) return { error: b.error };
  const sides = [];
  for (let k = 1; k <= 3; k++) {
    const p = planRotate(tree, facadeId, k);
    sides.push({ k, to: p.to ?? null, ok: !p.errors.length, why: p.errors[0] ?? null });
  }
  return { facade: b.facade.id, entrance: b.facade.flags?.entrance ?? null, sides };
}

// ── Server ───────────────────────────────────────────────────────────────────
loadTree();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname;
    // A write from another site's page (a no-cors text/plain POST needs no
    // preflight) would rewrite content/ under the dev's nose.
    if (req.method !== 'GET' && req.method !== 'HEAD' && foreignOrigin(req)) return json(res, 403, { error: 'cross-origin write refused' });

    if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
      return send(res, 200, await readFile(join(HERE, 'index.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && path === '/studio.js') {
      return send(res, 200, await readFile(join(HERE, 'studio.js')), 'text/javascript; charset=utf-8');
    }

    // The shared theme palettes, served straight out of client/shared so the
    // Studio wears the dev panel's themes rather than a second copy of them.
    if (req.method === 'GET' && path === '/shared/themes.css') {
      return send(res, 200, await readFile(join(HERE, '..', '..', 'client', 'shared', 'themes.css')), 'text/css; charset=utf-8');
    }

    // The game's own zone-icon assets, served so the canvas rasterises the SAME file
    // the minimap masks rather than a canvas impression of it. Name-restricted to
    // `[A-Za-z0-9_-]` and joined onto a fixed directory, so the path cannot climb out
    // of it — the Studio is local-only, but a traversal here would read any file on
    // the machine and that is not a bet worth taking for one route.
    const icon = /^\/zone-icons\/([A-Za-z0-9_-]+)\.svg$/.exec(path);
    if (req.method === 'GET' && icon) {
      try {
        const buf = await readFile(join(HERE, '..', '..', 'client', 'game', 'assets', 'zone-icons', `${icon[1]}.svg`));
        return send(res, 200, buf, 'image/svg+xml; charset=utf-8');
      } catch { return send(res, 404, 'no such icon', 'text/plain; charset=utf-8'); }
    }

    // THE SEABED (client/shared/seabed.js) drawn as a depth map over the coast, for judging its
    // shape by eye. It lives here because the coast is what this tool edits: the page reads the
    // tree this server holds, so a shore you have just painted is the shore it shades, where the
    // flight bake it used to read went stale at every edit. `gl:seabed` is the gate; this is a
    // picture. The modules are the seabed's three and nothing else.
    if (req.method === 'GET' && path === '/seabed.html') {
      return send(res, 200, await readFile(join(HERE, 'seabed.html')), 'text/html; charset=utf-8');
    }
    const seaMod = /^\/client\/shared\/(seabed|landform|sea-swell)\.js$/.exec(path);
    if (req.method === 'GET' && seaMod) {
      return send(res, 200, await readFile(join(HERE, '..', '..', 'client', 'shared', `${seaMod[1]}.js`)), 'text/javascript; charset=utf-8');
    }
    // Every world tile on the ground floor and its biome, by the flight derive's own rule
    // (plugins/flight/biomes.js biomeOf), in the shape the flight bake has: { bounds, cells }.
    // A zone file carries no `danger` (it is computed live), and that only ever picks between
    // two land biomes, so what is sea comes out the same as the bake's.
    if (req.method === 'GET' && path === '/api/seabed') {
      const cells = {};
      let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
      for (const z of tree.zones.values()) {
        if (z.map_id !== 'map_world' || (z.grid_z ?? 0) !== 0 || z.grid_x == null || z.grid_y == null) continue;
        cells[z.grid_x + ',' + z.grid_y] = { biome: biomeOf(z) };
        minx = Math.min(minx, z.grid_x); maxx = Math.max(maxx, z.grid_x); miny = Math.min(miny, z.grid_y); maxy = Math.max(maxy, z.grid_y);
      }
      if (!Number.isFinite(minx)) return json(res, 404, { error: 'no map_world tiles in content/' });
      return json(res, 200, { bounds: { minx, maxx, miny, maxy }, cells });
    }

    // The catalog IS the form. Shipped whole so the client renders fields it has
    // never heard of, which is what stops this tool needing an edit per column.
    if (req.method === 'GET' && path === '/api/catalog') {
      const columns = zoneColumnCatalog();
      const flags = Object.fromEntries(Object.entries(TAG_CATALOG).filter(([, d]) => d?.scope === 'zone'));
      const refs = {};
      for (const def of [...Object.values(columns), ...Object.values(flags)]) {
        if (def.refTable && !refs[def.refTable]) refs[def.refTable] = refOptions(def.refTable);
      }
      return json(res, 200, { columns, flags, refs });
    }

    // One map's tiles plus the DERIVED spec for each — never a colour this server
    // decided on.
    if (req.method === 'GET' && path === '/api/world') {
      const mapId = url.searchParams.get('map');
      const { render } = world();
      const idx = zoneIndex();
      // The RESOLVED name, not the authored one: a map that derives its name has
      // no `name` key at all, and a list showing its id instead would be the tool
      // disagreeing with the build about what the thing is called.
      const maps = [...tree.maps.values()].map(m => ({
        id: m.id, name: deriveMapName(m, idx) || m.id, parent_zone_id: m.parent_zone_id,
      }));
      const counts = new Map();
      for (const z of tree.zones.values()) counts.set(z.map_id, (counts.get(z.map_id) || 0) + 1);
      const mapNames = new Map(maps.map(m => [m.id, m.name]));
      const prefixes = prefixIndex(), regions = regionIndex();
      const zones = mapId
        ? [...tree.zones.values()].filter(z => z.map_id === mapId).map(z => ({
            // No `marker`: the canvas letters a tile from `spec.label` and nothing
            // reads a marker here (regress asserts draw() doesn't). A second copy
            // of the glyph shipped to a non-consumer is how the next reader
            // concludes there are two ways to letter a tile.
            id: z.id, name: zoneName(z), grid_x: z.grid_x, grid_y: z.grid_y, grid_z: z.grid_z,
            spec: render.get(z.id)?.spec ?? {},
            prov: provOf(z),
            // Which district this tile reads as, and WHY — the district view tints
            // from this, and the tile inspector states it. Shipped with the tile
            // rather than fetched per district so switching views is instant.
            district: districtOfZone(z, prefixes, regions),
            // Which REGION this tile belongs to — `flags.region_id`, the taxonomy's
            // SSOT for it (docs/reference/land-taxonomy.md), shipped raw rather than
            // resolved to a name because the client already has the region list and
            // a second copy of the name per tile is 15,307 of them.
            //
            // Region and district are different questions and the tile answers both:
            // a region is the spatial place a pilot navigates to, a district is the
            // land-use identity a pedestrian walks into. Don't infer either from the
            // other, and don't parse the zone id for it.
            region: z.flags?.region_id || null,
            // Buildings are what the rectangle fill refuses to touch, and this is the
            // authoritative test — `flags.building_type`, the same field `bt` reads to
            // decide what stops a truck. NOT `spec.height` or a rooftop feature, which
            // are presentation and would make the guard a question about how a tile
            // DRAWS rather than what it IS.
            building: !!z.flags?.building_type,
          }))
        : [];
      return json(res, 200, {
        maps: maps.map(m => ({ ...m, tiles: counts.get(m.id) || 0 })).sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0)),
        mapId, zones,
        portals: mapId ? portalsOnMap(mapId, mapNames) : {},
        // The region list, for the lock picker. Bounds are deliberately NOT sent:
        // they are derived from member tiles at read time and never stored (moving a
        // region must not be able to desync them), and the client already holds every
        // tile's `region`, so it can derive what it needs from the same source.
        regions: [...tree.regions.values()].map(r => ({ id: r.id, name: r.name }))
          .sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id))),
        terrains: Object.entries(palette?.terrains || {}).map(([key, t]) => ({ key, label: t.label || key, fill: t.fill })),
      });
    }

    // Every district, with how many tiles claim it and how. Also the two things a
    // list of districts cannot show by itself: tiles claiming a district that does
    // not exist, and tiles claiming nothing at all.
    if (req.method === 'GET' && path === '/api/districts') {
      return json(res, 200, { ...districtsView(), catalog: districtColumnCatalog() });
    }

    // Every spawn on one map, folded onto the tiles you would meet it through.
    // Read-only: the Studio places no monsters, it only shows you where they are.
    if (req.method === 'GET' && path === '/api/threat') {
      const mapId = url.searchParams.get('map');
      if (!mapId) return json(res, 400, { error: 'map is required' });
      return json(res, 200, threatView(mapId));
    }

    // One district's authored row. PUT writes content/districts/<id>.json.
    const dm = path.match(/^\/api\/district\/(.+)$/);
    if (dm) {
      const id = decodeURIComponent(dm[1]);
      const row = tree.districts.get(id);
      if (!row) return json(res, 404, { error: 'no such district' });
      if (req.method === 'GET') return json(res, 200, { district: row });
      if (req.method === 'PUT') {
        let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { errors: ['body is not JSON'] }); }
        if (body.id !== id) return json(res, 400, { errors: ['id in body does not match the URL'] });
        const r = await action(`District ${row.name || id}`, () => saveDistrict(body));
        if (!r.ok) return json(res, 422, r);
        return json(res, 200, { district: tree.districts.get(id), ...districtsView(), journal: journalView() });
      }
    }

    // Assignment: paint flags.district across a stroke of tiles. Same shape as
    // /api/paint, and deliberately the same gesture — a district is a region of
    // the map, so it is painted like one.
    if (req.method === 'POST' && path === '/api/assign') {
      let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { errors: ['body is not JSON'] }); }
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const into = body.district || null;
      const label = into
        ? `Assign ${tree.districts.get(into)?.name || into} — ${ids.length} tile(s)`
        : `Clear district — ${ids.length} tile(s)`;
      const r = await action(label, () => assignDistrict(ids, into));
      return json(res, 200, { ...r, ...districtsView(), journal: journalView() });
    }

    // A map's own properties. PUT writes content/maps/<id>.json and pushes the
    // anchor onto every tile in the same action.
    const mm = path.match(/^\/api\/map\/(.+)$/);
    if (mm) {
      const id = decodeURIComponent(mm[1]);
      const row = tree.maps.get(id);
      if (!row) return json(res, 404, { error: 'no such map' });
      if (req.method === 'GET') return json(res, 200, mapView(row));
      if (req.method === 'PUT') {
        let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { errors: ['body is not JSON'] }); }
        if (body.id !== id) return json(res, 400, { errors: ['id in body does not match the URL'] });
        const r = await action(`Map ${deriveMapName(row, zoneIndex()) || id}`, () => saveMap(body));
        if (!r.ok) return json(res, 422, r);
        return json(res, 200, { ...r, ...mapView(tree.maps.get(id)), journal: journalView() });
      }
    }

    // The authored row itself, for the inspector.
    const zm = path.match(/^\/api\/zone\/(.+)$/);
    if (zm) {
      const id = decodeURIComponent(zm[1]);
      if (req.method === 'GET') {
        const row = tree.zones.get(id);
        if (!row) return json(res, 404, { error: 'no such zone' });
        // `exits` is DERIVED and travels with the tile: the inspector must be able
        // to say where every step lands without the client holding the graph.
        return json(res, 200, { zone: row, spec: world().render.get(id)?.spec ?? {}, prov: provOf(row),
          exits: exitsOf(id, mapNameIndex()) });
      }
      if (req.method === 'PUT') {
        // Only a zone that exists can be saved. This is the same rule the map and
        // district routes enforce, and it is carrying more than symmetry: the id
        // becomes a filename in saveZone, so an id this tree has never heard of is
        // either a new entity (which the Studio deliberately does not create — spec
        // §10.1) or a path pointed somewhere it must not write.
        if (!tree.zones.has(id)) return json(res, 404, { error: 'no such zone' });
        let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { errors: ['body is not JSON'] }); }
        if (body.id !== id) return json(res, 400, { errors: ['id in body does not match the URL'] });
        const was = tree.zones.get(id);
        const r = await action(`Edit ${zoneName(was) || id}`, () => saveZone(body));
        if (!r.ok) return json(res, 422, r);
        // spec AND prov: setting Map Icon changes which rung wins, so the inspector's
        // explanation and the canvas badge have to move with the save that caused it.
        return json(res, 200, { ok: true, spec: world().render.get(id)?.spec ?? {},
          prov: provOf(tree.zones.get(id)), journal: journalView() });
      }
    }

    // A paint stroke: many tiles, one derive, one response.
    if (req.method === 'POST' && path === '/api/paint') {
      const { ids = [], terrain = null } = JSON.parse(await readBody(req) || '{}');
      if (terrain && !palette?.terrains?.[terrain]) return json(res, 400, { errors: [`no palette entry for "${terrain}"`] });
      const errors = [];
      await action(terrain
        ? `Paint ${palette.terrains[terrain].label || terrain} — ${ids.length} tile(s)`
        : `Clear terrain — ${ids.length} tile(s)`, async () => {
        for (const id of ids) {
          const row = tree.zones.get(id);
          if (!row) { errors.push(`${id}: no such zone`); continue; }
          // A BUILDING IS NOT GROUND. Painting one is silently destructive: the tile
          // keeps its rooftop but loses its map code, because derive suppresses a label
          // on painted ground and resolveTerrain reads flags.terrain before its own
          // "a building footprint is not ground" rung. Hall of Records and Halloran's
          // Fix-It were both in that state, codeless and looking untouched. Refused
          // here so the brush cannot do it, and content:lint errors if it arrives any
          // other way. CLEARING terrain on one is always allowed — that is the repair.
          const fl = row.flags || {};
          if (terrain && row.map_id === 'map_world' && (fl.facade || fl.is_building)) {
            errors.push(`${id} (${row.name || 'unnamed'}): a building tile cannot carry ground — painting it would remove its map code`);
            continue;
          }
          const flags = { ...fl };
          if (terrain) flags.terrain = terrain; else delete flags.terrain;
          // ── PAINTING GROUND DROPS THE TILE'S HARDCODED COLOUR ────────────────
          // `deriveColors` is `zone.bg_color ?? entry.fill` — AUTHORED FIRST — so a
          // tile carrying a top-level colour renders that hex forever and the brush
          // is a visual no-op on it. 4,813 tiles were in that state: paint wrote
          // flags.terrain, the minimap class changed, and the canvas did not move.
          // Worse for roads, which took the colour of whatever they were painted on
          // and so looked different tile to tile along one street — a road should be
          // a road wherever it is laid.
          //
          // Those columns are pre-terrain BULK FILL that derive has otherwise
          // discarded (see the registry note on zones.omitWhenNull), and deleting
          // the key is the documented way to say "whatever the palette gives me" —
          // `omitWhenNull` is what makes an absent key import as NULL rather than
          // leaving the old value standing in prod.
          //
          // Only ever on the tiles in this stroke, so nothing changes until you
          // paint it, and CLEARING terrain drops them too: a tile handed back to the
          // palette must not keep the fill of the ground it no longer has.
          const next = { ...row, flags };
          delete next.bg_color;
          delete next.color;
          const r = await saveZone(next);
          if (!r.ok) { errors.push(`${id}: ${r.errors.join('; ')}`); continue; }
          // ── GROUND THE NEW SURFACE CANNOT CARRY GOES WITH IT ─────────────────
          // Paving a road to grass used to leave the road's street lights standing
          // on the grass. Nothing said so at the time; you met it later as a MOVE
          // being refused ("has 1 thing(s) standing"), several actions away from the
          // paint that caused it, and the tile looked fine.
          //
          // The rule is authored, not written here: `props.frontage` in the terrain
          // palette is what makes a surface a street, and street furniture needs a
          // street. So this asks the palette rather than holding a list of terrains
          // that would drift from it.
          //
          // Deliberately narrow — `light_type: 'streetlight'` only. A lamp or an
          // overhead belongs to a ROOM and is nothing to do with the ground outside
          // it, and widening this to "furniture on the tile" would quietly bin a
          // player's own things. It rides the same action, so one Ctrl+Z puts both
          // the terrain and the lights back.
          if (!terrainCarriesStreet(terrain)) {
            for (const fu of streetFurnitureIn(id)) await deleteRow('furniture', fu.id);
          }
        }
      });
      const { render } = world();
      // The stroke plus everything it changed the LOOK of. A tile the palette
      // auto-tiles draws a connector derived from its neighbours, so painting one
      // road tile re-draws the four around it — and returning only the painted ids
      // would leave a new lane meeting an old one that still thinks it is a dead
      // end, until you reloaded the map. One tile of radius is the whole blast
      // radius of deriveAutoTile, so this is complete rather than generous.
      const touched = new Set(ids.filter(i => tree.zones.has(i)));
      for (const id of [...touched]) for (const n of orthoNeighbours(id)) touched.add(n);
      return json(res, errors.length ? 207 : 200, {
        errors,
        specs: Object.fromEntries([...touched].map(i => [i, render.get(i)?.spec ?? {}])),
        provs: Object.fromEntries([...touched].map(i => [i, provOf(tree.zones.get(i))])),
        journal: journalView(),
      });
    }

    // ── Move a building ──────────────────────────────────────────────────────
    // Arming: the cheap half of the refusals, once, so the ghost can be honest
    // while the cursor moves instead of one POST per hovered cell.
    const arm = path.match(/^\/api\/move-arm\/(.+)$/);
    if (req.method === 'GET' && arm) {
      const r = moveArm(decodeURIComponent(arm[1]));
      return json(res, r.error ? 400 : 200, r);
    }

    // A PLAN WRITES NOTHING. It is the same call the commit makes, so what the
    // panel lists is what would land — not a description of it maintained beside
    // the thing it describes.
    if (req.method === 'POST' && path === '/api/move-plan') {
      const { facadeId, toX, toY, donorId = null } = JSON.parse(await readBody(req) || '{}');
      const plan = planMove(tree, facadeId, Number(toX), Number(toY), { donorId });
      const donor = plan.donorId ? tree.zones.get(plan.donorId) : null;
      return json(res, 200, {
        errors: plan.errors, warnings: plan.warnings, label: plan.label,
        files: planFiles(plan).map(f => `${f.table}/${f.id}`),
        donor: donor ? { id: donor.id, name: donor.name, terrain: donor.flags?.terrain ?? null } : null,
        // What the eyedropper may pick instead: the plain ground touching the hole.
        donorOptions: (() => {
          const f = tree.zones.get(facadeId);
          if (!f) return [];
          const out = [];
          for (const id of orthoNeighbours(facadeId)) {
            const z = tree.zones.get(id);
            if (z && !isBuildingish(z)) out.push({ id, name: zoneName(z), terrain: z.flags?.terrain ?? null });
          }
          return out;
        })(),
      });
    }

    if (req.method === 'POST' && path === '/api/move') {
      const { facadeId, toX, toY, donorId = null } = JSON.parse(await readBody(req) || '{}');
      const plan = planMove(tree, facadeId, Number(toX), Number(toY), { donorId });
      const r = await action(plan.label, () => applyPlan(plan));
      if (!r.ok) return json(res, 422, r);
      // `facadeId` comes back because it CHANGED: the destination row is the
      // building now, and a client still holding the old id would open a tile that
      // is a patch of street.
      return json(res, 200, { ...r, facadeId: plan.facadeId, journal: journalView() });
    }

    // ── Turn a building ──────────────────────────────────────────────────────
    const turn = path.match(/^\/api\/turn-options\/(.+)$/);
    if (req.method === 'GET' && turn) {
      const r = turnOptions(decodeURIComponent(turn[1]));
      return json(res, r.error ? 400 : 200, r);
    }

    if (req.method === 'POST' && path === '/api/rotate') {
      const { facadeId, k = 1 } = JSON.parse(await readBody(req) || '{}');
      const plan = planRotate(tree, facadeId, Number(k));
      const r = await action(plan.label, () => applyPlan(plan));
      if (!r.ok) return json(res, 422, r);
      return json(res, 200, { ...r, from: plan.from, to: plan.to, journal: journalView() });
    }

    // ── Undo / redo ──────────────────────────────────────────────────────────
    // The log itself, so a reloaded tab still knows what this session did — the
    // files it is apologising for outlive the page.
    if (req.method === 'GET' && path === '/api/journal') return json(res, 200, journalView());

    if (req.method === 'POST' && (path === '/api/undo' || path === '/api/redo')) {
      const back = path === '/api/undo';
      const entry = back ? applied[applied.length - 1] : undoneStack[undoneStack.length - 1];
      if (!entry) return json(res, 409, { errors: [back ? 'nothing to undo' : 'nothing to redo'] });
      const r = await applyEntry(entry, back ? 'before' : 'after');
      // 409, not 422: nothing is wrong with the request — the world moved under it,
      // and the entry stays exactly where it is so the next attempt is the same one.
      if (!r.ok) return json(res, 409, { ...r, journal: journalView() });
      if (back) { applied.pop(); undoneStack.push(entry); }
      else { undoneStack.pop(); applied.push(entry); }
      return json(res, 200, { ...r, direction: back ? 'undo' : 'redo', journal: journalView() });
    }

    // The authored half of the audit, live (§8.4). It reads the tree from DISK, so
    // it is answering about what would actually ship — and the derived half is not
    // pretended at: those rules need an import and say so in the UI.
    if (req.method === 'GET' && path === '/api/lint') {
      const { errors, warnings } = lintContentTree(CONTENT_DIR, { tree: lintTreeNow() });
      // `world()` ALREADY RAN THIS. deriveWorld projects the edges and returns
      // `undeclaredOneWays` with them, memoised on the same cache a paint stroke
      // invalidates — so the second projectEdges here was 0.23 s spent recomputing a
      // number sitting in `derived`, on the one endpoint that had no budget for it.
      return json(res, 200, { errors, warnings, undeclaredOneWays: world().undeclaredOneWays.length });
    }

    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 500, { error: String(err?.message || err) });
  }
});

// Loopback only: the Studio writes content/ with no login. STUDIO_HOST=0.0.0.0
// opens it to the LAN on purpose.
server.listen(PORT, process.env.STUDIO_HOST || '127.0.0.1', () => {
  console.log(`Studio → http://localhost:${PORT}`);
  console.log(`Editing files under ${CONTENT_DIR} — no database in this process.`);
});
