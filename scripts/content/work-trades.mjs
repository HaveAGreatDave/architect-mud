// Gives the city's working NPCs a trade, so they change into work clothes on shift (client/shared/work-wear.js,
// docs/npc-clothing.md "Work clothes"), and moves the dancers' costumes off their street clothes.
//
//   node scripts/content/work-trades.mjs           # dry run: prints who gets what
//   node scripts/content/work-trades.mjs --apply   # writes content/npcs/*.json
//
// Writes `flags.trade` on NPCs with a work zone and a schedule, in the city's districts only (the Reach, the
// Thornwarren and the Under dress as they're written). The trade comes from the personality first, then the
// workplace's building type. An NPC that already has a trade is left alone, so it's safe to run again. Then
// run `npm run content:import`.
//
// Dancers (`flags.stripper`): each gets a different costume from the table (`flags.work_variant`), her
// `figure_work` goes (the table's look replaces it), and her own clothes become her coat over street clothes,
// since the costume is now what she changes into at the club.

import fs from 'fs';
import { canonicalJson } from './lib.mjs';
import { WORK_WEAR, workLayers } from '../../client/shared/work-wear.js';

const APPLY = process.argv.includes('--apply');
const Z = new Map(), maps = new Map();
for (const f of fs.readdirSync('content/zones')) { const z = JSON.parse(fs.readFileSync('content/zones/' + f)); Z.set(z.id, z); }
for (const f of fs.readdirSync('content/maps')) { const m = JSON.parse(fs.readFileSync('content/maps/' + f)); maps.set(m.id, m); }
const outer = (id) => { let z = Z.get(id), n = 0; while (z && n++ < 20) { const p = z.parent_zone || maps.get(z.map_id)?.parent_zone_id; if (!p || !Z.get(p)) break; z = Z.get(p); } return z; };

const CITY = new Set(['glasshouse', 'industrial', 'nightlife', 'marrow', 'yards', 'docks', 'residential', 'commercial', 'filaments', 'halcyon_fields', 'ashway']);
const BY_PERSONALITY = { police: 'police', guard: 'security', bartender: 'bartender', doctor: 'medic', scientist: 'lab', preacher: 'clergy',
  charter_pilot: 'pilot', clerk: 'office', official: 'office', corporate: 'office', professional: 'office' };
const BY_TYPE = [
  [/^(?:bar|shebeen|sports_bar|palais_bar|honkytonk|nightclub)$/, 'bartender'],
  [/^(?:diner|noodle_bar|chip_shop|frank_stand|soup_kitchen|peanut_roaster|ballpark|ice_rink)$/, 'cook'],
  [/^(?:coffee_shop|cafe)$/, 'barista'],
  [/^(?:clinic|bonesetter|vet)$/, 'medic'],
  [/^fire_station$/, 'fire'],
  [/^(?:wharf|fish_works|boathouse|boatshed|quay)$/, 'dock'],
  [/^(?:warehouse|cold_storage|fabrication|truck_depot|container_yard|freight_office|freight_forwarder|incinerator|substation|cooling_plant|power|pumping_station|gasholder|exchange|hydro|water_tower|fuel_yard)$/, 'industrial'],
  // an apron behind the counter; a chain store or a kiosk has its tabard. A boutique, a tailor, a fence, a tattooist
  // and the like dress as themselves
  [/^(?:butcher|grocery|bodega|shop|chem_supply|gun_shop|water_seller|mercantile|outfitter|off_licence|hardware|laundromat|cobbler|locksmith|taxidermist)$/, 'shop'],
  [/^(?:dept_store|souvenir_shop|fuel_yard)$/, 'retail'],
  [/^(?:hotel|bead_tower|atrium_court|members_club|sky_court|lens_hall|land_office|office|corporate_office|bank|civic|auction_house|lending_library|museum|box_office|concert_hall|vtol_dealer|vtol_salon|vtol_coachhouse|harbour_office|transit_halt|palais_foyer)$/, 'office'],
];
const SKIP = new Set(['stripper', 'tv_host', 'robot', 'mercenary', 'dealer', 'gambler', 'consort', 'lowlife', 'vagrant', 'thug']);
// a customer, a covert dealer or a regular who happens to have a work zone isn't staff
// people whose own clothes are the point of them, whatever their workplace says
const KEEP = new Set(["npc_glitch.json", "npc_hf_culhane.json", "npc_halcyon_vp.json"]);
const NOT_STAFF = new Set(['civilian', 'dealer', 'gambler']);
// her coat, if her first layer is one; a dress or a robe isn't for the street
const COAT = /\b(?:coat|jacket|parka|puffer|raincoat|mac|bomber|shrug|duster|anorak)\b/i;

// a dancer's street clothes under her own coat
const STREET_TOPS = ['a grey marl hoodie', 'a black roll-neck sweater', 'an oversized band T-shirt', 'a cropped white sweatshirt', 'a striped long-sleeved top', 'a cream knitted jumper'];
const STREET_LEGS = ['black skinny jeans and trainers', 'grey joggers and white trainers', 'ripped blue jeans and ankle boots', 'black leggings and trainers', 'wide-leg jeans and boots'];

const rows = [];
let dancerIx = 0;
const files = fs.readdirSync('content/npcs').sort();
for (const f of files) {
  const path = 'content/npcs/' + f, n = JSON.parse(fs.readFileSync(path, 'utf8')), fl = n.flags || (n.flags = {});
  let changed = false;
  if (fl.stripper) {
    if (!Number.isInteger(fl.work_variant)) {
      const list = WORK_WEAR.dancer[n.sex === 'female' ? 'female' : 'male'];
      fl.work_variant = dancerIx++ % list.length;
      const first = (fl.clothing_layers || [])[0], coat = first && COAT.test(first) ? first : null, i = fl.work_variant;
      fl.clothing_layers = [coat || 'a long black wool coat', STREET_TOPS[i % STREET_TOPS.length], STREET_LEGS[i % STREET_LEGS.length], n.sex === 'female' ? 'a plain bra and briefs' : 'plain boxers'];
      delete fl.figure_work;
      changed = true;
      rows.push(`dancer    | ${n.name.padEnd(28)} | on: ${workLayers(n).join(', ')} | off: ${fl.clothing_layers.join(', ')}`);
    }
  } else if (!fl.trade && n.work_zone_id && n.vendor_schedule && Object.keys(n.vendor_schedule).length && !SKIP.has(fl.personality)) {
    const o = outer(n.work_zone_id), region = o?.flags?.region || o?.flags?.district || '';
    if (!CITY.has(region)) continue;
    const type = o?.flags?.building_type || '';
    let trade = BY_PERSONALITY[fl.personality] || null;
    if (fl.personality === 'labourer') trade = /^(?:wharf|fish_works|boatshed|quay)$/.test(type) ? 'dock' : 'industrial';
    if (!trade && (NOT_STAFF.has(n.npc_type) || KEEP.has(f))) continue;
    if (!trade) for (const [re, t] of BY_TYPE) if (re.test(type)) { trade = t; break; }
    if (!trade || !WORK_WEAR[trade]) continue;
    fl.trade = trade;
    changed = true;
    const own = fl.clothing_layers || [], on = workLayers(n);
    rows.push(`${trade.padEnd(9)} | ${n.name.padEnd(28)} | ${on === own ? 'own' : 'TABLE'} | on: ${(on || [])[0] || '-'}`);
  }
  if (changed && APPLY) fs.writeFileSync(path, canonicalJson(n));
}
console.log(rows.join('\n'));
console.log(`\n${rows.length} NPCs ${APPLY ? 'written' : 'would change (dry run; --apply to write)'}`);
