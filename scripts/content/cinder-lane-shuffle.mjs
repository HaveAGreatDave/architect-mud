/**
 * THE CINDER LANE SHUFFLE: three shops change places.
 *
 *   node scripts/content/cinder-lane-shuffle.mjs [--dry-run]
 *
 *   901,908   NO REGERTS, its door east onto Cinder Lane (was 901,905, door south).
 *   901,909   SECOND SKIN, its door east (was 901,908).
 *   901,905   DEAD SPACE INTERIORS, its door south (was 901,909, door east).
 *
 * The facade tiles keep their zone ids; each building's name, type, flags and description move to
 * its new tile, and its rooms, map, connection and door follow the facade. Every room keeps its id.
 * The GLASS models bind by name (Second Skin, Dead Space Interiors) or type (tattooist), so they
 * follow without a change. Not idempotent: run it once.
 */
import { loadContentStore } from './halcyon/lib.mjs';

const DRY = process.argv.includes('--dry-run');
const store = loadContentStore();
const get = (id) => { const z = store.get('zones', id); if (!z) throw new Error(`${id} does not exist`); return z; };
const T905 = 'zone_district_901_905', T908 = 'zone_district_901_908', T909 = 'zone_district_901_909';

const B = {
  regerts: { from: T905, front: 'zone_regerts_stair', rooms: ['zone_regerts_stair', 'zone_regerts_room', 'zone_util_zone_regerts_stair'],
    map: 'map_int_regerts', conn: 'conn_district_901_905_north_1r51', door: null, name: 'No Regerts' },
  skin: { from: T908, front: 'zone_drum_shop', rooms: ['zone_drum_shop', 'zone_drum_basement', 'zone_util_zone_drum_basement'],
    map: 'map_int_drum', conn: 'conn_district_901_908_west_nseq', door: 'door_shoddy_zone_district_901_908_in', name: 'Second Skin' },
  dead: { from: T909, front: 'zone_furniture_store', rooms: ['zone_furniture_store', 'zone_furniture_util'],
    map: 'map_int_furniture', conn: 'conn_district_901_909_west_3dko', door: 'door_shoddy_zone_district_901_909_in', name: 'Dead Space Interiors' },
};
for (const b of Object.values(B)) {
  const z = get(b.from);
  if (z.flags?.building_name !== b.name) throw new Error(`${b.name} is not on ${b.from} (already run?)`);
  b.src = structuredClone(z);
}

// Street side, the way in, and the reverse of the way in for each target tile.
const SITES = {
  [T908]: { street: 'zone_district_902_908', out: 'east', inn: 'west', district: 'glasshouse' },
  [T909]: { street: 'zone_district_902_909', out: 'east', inn: 'west', district: 'glasshouse' },
  [T905]: { street: 'zone_district_901_906', out: 'south', inn: 'north', district: 'filaments' },
};

function place(b, to, description) {
  const s = SITES[to], src = b.src, cur = get(to);
  store.put('zones', {
    ...cur, name: src.name, description, ambient_theme: src.ambient_theme ?? cur.ambient_theme,
    ambient_events: src.ambient_events ?? cur.ambient_events,
    exits: { [s.out]: s.street, [s.inn]: b.front },
    flags: { ...src.flags, district: s.district, entrance: s.out, world_exit_zone: s.street },
  });
  for (const id of b.rooms) {
    const z = get(id);
    let exits = z.exits;
    if (id === b.front) {
      exits = Object.fromEntries(Object.entries(z.exits || {}).filter(([, t]) => t !== b.from));
      exits[s.out] = to;
    }
    const flags = { ...z.flags };
    if (flags.world_exit_zone) flags.world_exit_zone = to;
    store.patch('zones', id, { parent_zone: to, exits, flags });
  }
  store.patch('maps', b.map, { parent_zone_id: to });
  store.patch('connections', b.conn, { a: to, b: b.front, dir: s.inn });
  if (b.door) store.patch('doors', b.door, { zone_id: to, exit_dir: s.inn, target_zone: b.front });
}

place(B.regerts, T908, B.regerts.src.description);
place(B.skin, T909, B.skin.src.description);
place(B.dead, T905, B.dead.src.description.replace('The door is west; the road runs east.', 'The door is north; the road runs south.'));

const written = store.flush({ dryRun: DRY });
console.log(`${DRY ? 'DRY RUN: ' : ''}${written.length} file(s) ${DRY ? 'would be written' : 'written'}`);
for (const p of written) console.log('  ' + p.replace(/.*content[\\/]/, 'content/'));
