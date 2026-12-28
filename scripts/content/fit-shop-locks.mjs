// Fit every way into a shop that keeps hours with a hololock.
//
//   node scripts/content/fit-shop-locks.mjs [--write | --check]     (--check is the gate: red if there's a way in to fit)
//
// A closed shop is a locked door and nothing else (plugins/commerce/shopdoor.js): the lock drops at closing time,
// lifts at opening time, and is the only thing that keeps anybody out. So a way in with no lock on it is a shop
// that never shuts. plugins/commerce/regress.js walks the live world and fails on one; this is what fits it.
//
// THE WAYS IN are every step into the shop from a room you can reach from the street without going through a shop:
// the street itself, a lobby, a landing, a quay. A stockroom or a cellar behind the counter isn't one, since you
// had to be in the shop to get there.
//
//   1. A way in whose door already has a lock is left alone, whatever the lock is.
//   2. A door with no lock gets `lock:shoplock`.
//   3. A step with no door gets one, on the pair's connection file, and a connection file where the step came from
//      the grid alone. An unblocked connection over a grid edge claims that edge and changes no exit.
//
// NOT SHOPS, for this: a room flagged `open_all_hours` (a rink, a tunnel somebody trades in), a boat berth, a flat
// (its front door has its own hololock) and a pitch out in the street.
//
// A STORE THAT NEVER SHUTS (a dealer's showroom, whose tile carries `dealer_stock`, or an `open_all_hours` room somebody
// trades in) still has a hololock on its street door, standing unlocked: it can be locked and hacked like any other,
// and no closing time works it. Its room is flagged `open_all_hours`, so the last of the staff out doesn't lock it
// either (server/engine/ai-behaviour.js).
//
// Idempotent: a second run finds every shop fitted and does nothing.

import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';

// a boat berth, as plugins/powerboat/yard.js berthKind reads it (importing that loads the whole engine)
const berthKind = (z) => !!(z.flags.boat_covered || z.flags.boat_hardstanding || Number(z.flags.marina_berths) > 0);

const WRITE = process.argv.includes('--write');

const readDir = (t) => {
  const d = path.join(CONTENT_DIR, t);
  return fs.readdirSync(d).filter((f) => f.endsWith('.json'))
    .map((f) => ({ file: path.join(d, f), data: JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) }));
};

const zones = new Map(readDir('zones').map((z) => [z.data.id, z.data]));
const npcs = readDir('npcs').map((n) => n.data);
const connections = readDir('connections').map((c) => c.data);
const doorFiles = readDir('doors');
const connIds = new Set(connections.map((c) => c.id));
const doorIds = new Set(doorFiles.map((d) => d.data.id));

// The lock, as plugins/commerce/shopdoor.js registers its defaults, written onto the row so a door states its own
// terms, as every other authored lock in content/doors does.
const SHOP_LOCK = {
  canHack: true,
  difficulty: 4,
  messages: {
    denied: 'The shop lock reads your hand and declines to recognise it.',
    lock: 'The bolt drops and the shopfront goes quiet.',
    unlock: 'The bolt lifts. The shop door swings in.',
  },
};

// Which rooms are shops with a closing time? The tests shopdoor.js runs: an interior where somebody with stock and
// a timetable works, that hasn't said it never shuts.
const shops = new Set();
for (const n of npcs) {
  const z = zones.get(n.work_zone_id);
  if (!z?.flags?.is_interior || n.flags?.covert) continue;
  if (!(n.vendor_inventory || []).length || !Object.keys(n.vendor_schedule || {}).length) continue;
  if (z.flags.open_all_hours || z.flags.is_apartment || berthKind(z)) continue;
  shops.add(z.id);
}

// Every step in the world: a zone's own exits, and the connections.
const steps = new Map();   // zone id -> Map(target -> dir)
const step = (a, b, dir) => { if (!steps.has(a)) steps.set(a, new Map()); if (!steps.get(a).has(b)) steps.get(a).set(b, dir); };
const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up', in: 'out', out: 'in' };
for (const z of zones.values()) for (const [dir, v] of Object.entries(z.exits || {})) for (const t of [v].flat()) if (zones.has(t)) step(z.id, t, dir);
for (const c of connections) {
  if (c.blocked) continue;
  step(c.a, c.b, c.dir);
  if (!c.one_way && OPPOSITE[c.dir]) step(c.b, c.a, OPPOSITE[c.dir]);
}

// what you can reach from the street with every shop shut
const outside = new Set([...zones.values()].filter((z) => !z.flags?.is_interior && !z.flags?.is_apartment).map((z) => z.id));
for (const id of outside) for (const t of steps.get(id)?.keys() || []) if (!shops.has(t)) outside.add(t);

const hasLock = (d) => Object.keys(d.tags || {}).some((k) => k.startsWith('lock:'));
const between = (x, y) => connections.filter((c) => !c.blocked && ((c.a === x && c.b === y) || (c.a === y && c.b === x)));
const slug = (id) => id.replace(/^zone_/, '');
const fresh = (base, taken) => { let id = base, n = 2; while (taken.has(id)) id = `${base}_${n++}`; taken.add(id); return id; };

const report = { tagged: [], fitted: [], linked: [], hasLock: [], sealed: [] };
const writes = new Map();

for (const shopId of [...shops].sort()) {
  const shop = zones.get(shopId);
  const ways = [...steps].filter(([from, to]) => from !== shopId && outside.has(from) && to.has(shopId)).map(([from]) => from);
  if (!ways.length) { report.sealed.push([shopId, shop.name]); continue; }

  for (const from of ways) {
    const conns = between(shopId, from);
    const existing = doorFiles.find(({ data: d }) => conns.some((c) => c.id === d.connection_id)
      || (d.zone_id === shopId && d.target_zone === from) || (d.zone_id === from && d.target_zone === shopId));
    if (existing) {
      if (hasLock(existing.data)) { report.hasLock.push([shopId, existing.data.id]); continue; }
      existing.data.tags = { ...(existing.data.tags || {}), 'lock:shoplock': SHOP_LOCK };
      existing.data.lock_state = 'locked';   // the runtime sync sets it by the clock at boot
      writes.set(existing.file, existing.data);
      report.tagged.push([shopId, shop.name, existing.data.id]);
      continue;
    }

    let conn = conns.find((c) => c.lockable) || conns[0];
    if (!conn) {
      const dir = steps.get(from).get(shopId);
      conn = { a: from, b: shopId, blocked: false, dir, id: fresh(`conn_${slug(from)}_${dir}_shop`, connIds), lockable: true, one_way: false };
      connections.push(conn);
      writes.set(path.join(CONTENT_DIR, 'connections', `${conn.id}.json`), conn);
      report.linked.push([shopId, conn.id]);
    } else if (!conn.lockable) {
      conn.lockable = true;
      writes.set(path.join(CONTENT_DIR, 'connections', `${conn.id}.json`), conn);
    }
    const id = fresh(`door_shop_${slug(shopId)}`, doorIds);
    // ⚠ THE PAIR IS (conn.a, conn.b), NEVER (conn.a, "the shop"). `exit_dir` is conn.dir, which runs FROM conn.a.
    // Writing the shop's far side instead gave 30 rows zone_id === target_zone, a door from a tile to itself.
    const row = {
      connection_id: conn.id, door_type: 'basic', exit_dir: conn.dir, flags: {}, hololock_difficulty: 5,
      hp: 1000, hp_max: 1000, id, is_locked: 0, is_open: 0, lock_state: 'locked', name: null,
      tags: { 'lock:shoplock': SHOP_LOCK }, target_zone: conn.b, zone_id: conn.a,
    };
    const file = path.join(CONTENT_DIR, 'doors', `${id}.json`);
    doorFiles.push({ file, data: row });
    writes.set(file, row);
    report.fitted.push([shopId, shop.name, id, `from ${from} ${steps.get(from).get(shopId)}`]);
  }
}

// the stores that never shut: an unlocked hololock on the street door, and the flag that says so
const maps = readDir('maps').map((m) => m.data);
const trades = new Set(npcs.filter((n) => (n.vendor_inventory || []).length && !n.flags?.covert).map((n) => n.work_zone_id));
report.open = [];
for (const m of maps) {
  const room = zones.get(m.entry_zone_id), facade = zones.get(m.parent_zone_id), dealer = !!facade?.flags?.dealer_stock;
  if (!room?.flags?.is_interior || shops.has(room.id) || !(dealer || (room.flags.open_all_hours && trades.has(room.id)))) continue;
  const conn = between(room.id, facade.id)[0];
  if (!conn) continue;
  if (dealer && !room.flags.open_all_hours) {
    room.flags.open_all_hours = true;
    writes.set(path.join(CONTENT_DIR, 'zones', `${room.id}.json`), room);
  }
  const row = doorFiles.find(({ data: d }) => d.connection_id === conn.id);
  if (row && hasLock(row.data)) { report.hasLock.push([room.id, row.data.id]); continue; }
  const id = row?.data.id || fresh(`door_shop_${slug(room.id)}`, doorIds);
  const data = row?.data || {
    connection_id: conn.id, door_type: 'basic', exit_dir: conn.dir, flags: {}, hololock_difficulty: 5,
    hp: 1000, hp_max: 1000, id, is_locked: 0, is_open: 0, name: null, target_zone: conn.b, zone_id: conn.a,
  };
  data.tags = { ...(data.tags || {}), 'lock:hololock': { canHack: true, difficulty: 5 } };
  data.lock_state = 'unlocked';
  writes.set(row?.file || path.join(CONTENT_DIR, 'doors', `${id}.json`), data);
  report.open.push([room.id, room.name, id]);
}

const show = (label, rows, all = true) => {
  console.log(`\n${label} (${rows.length})`);
  if (all) for (const r of rows) console.log('  ' + r.join(' | '));
};
show('FITTED a new shop door', report.fitted);
show('WROTE a connection file for it', report.linked);
show('TAGGED an existing bare door', report.tagged);
show('FITTED an unlocked hololock on a store that never shuts', report.open);
show('LEFT ALONE, already locked', report.hasLock, false);
show('NO WAY IN from the street, so nothing to lock', report.sealed);

if (process.argv.includes('--check')) {
  if (writes.size) { console.log(`\n✗ ${writes.size} file(s) to write: a way into a shop has no lock on it. Run this with --write.`); process.exit(1); }
  console.log('\n✓ every way into a shop has a lock');
} else if (!WRITE) {
  console.log(`\nDRY RUN. ${writes.size} file(s) would be written. Re-run with --write.`);
} else {
  for (const [file, data] of writes) fs.writeFileSync(file, canonicalJson(data));
  console.log(`\n✓ ${writes.size} file(s) written.`);
}
