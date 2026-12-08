// Sites the WARDEN plate cameras at Coldwater's main-street junctions (docs/proposals/specter-patrols.md).
//
// WRITES: client/shared/warden-sites.js (the one list GLASS and the patrol plugin read) and one
// content/security_devices/secdev_warden_<x>_<y>.json per pole, on the police network. Re-running it is safe: it
// rewrites both from the zone files and deletes the device rows of poles no longer on the list.
//
// A junction is a street tile named "A + B" (the map names its crossings that way); it gets a pole when either
// street is on MAIN. The pole stands on the tile's corner nearest the middle of the crossing's blocks, CORNER of a
// tile off its centre.
//
// usage: node scripts/content/warden-sites.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';

const MAIN = new Set(['Meltwater Row', 'Halcyon Boulevard', 'Sorrel Way', 'Marrow Street', 'Ironside Street',
  'Kessler Street', 'The River Road', 'Kettle Lane', 'Cinder Lane', 'The Gate Road']);
const REGION = 'region_coldwater', CORNER = 0.36;
const dry = process.argv.includes('--dry');

const Z = path.join(CONTENT_DIR, 'zones'), D = path.join(CONTENT_DIR, 'security_devices');
const sites = [];
for (const f of fs.readdirSync(Z)) {
  if (!f.endsWith('.json')) continue;
  const z = JSON.parse(fs.readFileSync(path.join(Z, f), 'utf8'));
  if (z.flags?.region_id !== REGION || (z.grid_z ?? 0) !== 0 || z.grid_x == null || z.grid_x < 800) continue;
  if (z.flags?.is_building || z.flags?.building_type) continue;
  const parts = String(z.name || '').split(' + ');
  if (parts.length < 2 || !parts.some((p) => MAIN.has(p.trim()))) continue;
  // a fixed corner per tile, off its coordinates, so the poles don't all stand on the same side
  const h = (z.grid_x * 73856093) ^ (z.grid_y * 19349663);
  const ox = (h & 1 ? 1 : -1) * CORNER, oy = (h & 2 ? 1 : -1) * CORNER;
  sites.push({ id: `warden_${z.grid_x}_${z.grid_y}`, zone: z.id, x: z.grid_x, y: z.grid_y, ox, oy, name: z.name });
}
sites.sort((a, b) => a.y - b.y || a.x - b.x);

const head = `// WARDEN plate cameras (Wide-Area Recognition, Detection & ENforcement): one pole per main-street junction in
// Coldwater. WRITTEN BY scripts/content/warden-sites.mjs; edit the script, not this list.
// x, y: the junction tile; ox, oy: the pole's place on it, in tiles off the centre. See docs/proposals/specter-patrols.md.
`;
const body = `export const WARDEN_SITES = [\n${sites.map((s) => `  { id: '${s.id}', zone: '${s.zone}', x: ${s.x}, y: ${s.y}, ox: ${s.ox}, oy: ${s.oy} },   // ${s.name}`).join('\n')}\n];\n`;
const out = path.resolve('client/shared/warden-sites.js');

const keep = new Set(sites.map((s) => `secdev_${s.id}.json`));
const stale = fs.readdirSync(D).filter((f) => f.startsWith('secdev_warden_') && !keep.has(f));
console.log(`${sites.length} poles${stale.length ? `, ${stale.length} stale rows removed` : ''}`);
for (const s of sites) console.log(`  ${s.x},${s.y}  ${s.name}`);
if (dry) process.exit(0);

fs.writeFileSync(out, head + body);
for (const s of sites) {
  fs.writeFileSync(path.join(D, `secdev_${s.id}.json`), canonicalJson({
    battery: 1, battery_max: 1, concealment: 0, device_kind: 'warden', direction: 'north', hack_difficulty: 7,
    id: `secdev_${s.id}`, is_damaged: 0, is_powered: 1, is_recording: 0, network_id: 'net_police', owner_id: 'faction_police',
    placed_at: '1796688000', recording_buffer: [], status_flags: {}, storage_limit: 200, tier: 3, wired: 1, zone_id: s.zone,
  }));
}
for (const f of stale) fs.unlinkSync(path.join(D, f));
