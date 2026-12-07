// THE CHERRY PIT'S ROTA (docs/proposals/cherry-pit-interior.md "The rota"): writes the floor dancers'
// `vendor_schedule` into content/npcs from the crews and rules below. Run it after changing a crew;
// `--check` fails if a file doesn't match.
//
// Three crews of six or seven (four on the stages each set, the rest working the floor), three shifts from 14:00 to 6:00: the
// afternoon (14 to 20), the evening (20 to 1, filed under the day it starts and running past midnight) and the
// late (1 to 6, filed under the day it falls in, as the AI reads it). Each day a crew moves BACK
// one shift, so an evening is followed by an afternoon and nobody works the evening straight into the late.
// Each dancer has one night off a week, never the same night as anybody else in her crew, so a shift is
// never fewer than five. Glory and Margaux keep the red room and their own shifts; this is the floor.
//
// Each shift start is an interval in the club (client/shared/club-rota.js): the lights up while one crew
// goes off and the next comes on.
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SHIFTS = [{ from: 14, to: 20 }, { from: 20, to: 1 }, { from: 1, to: 6 }];
const CREWS = [
  // Jinx, Echo, Nova, Kiki, Saffron, Lana, Mabel
  ['npc_1783019600509', 'npc_cherry_dancer_echo', 'npc_cherry_dancer_nova', 'npc_cherry_dancer_kiki', 'npc_cherry_dancer_saffron', 'npc_cherry_dancer_lana', 'npc_cherry_dancer_mabel'],
  // Ruby, Lux, Mink, Vesper, Tilly, Fern, Rosa
  ['npc_1783019600618', 'npc_cherry_dancer_lux', 'npc_cherry_dancer_mink', 'npc_1783019600726', 'npc_cherry_dancer_tilly', 'npc_cherry_dancer_fern', 'npc_cherry_dancer_rosa'],
  // Coco, Opal, Peaches, Dahlia, Delilah, Sasha
  ['npc_cherry_dancer_coco', 'npc_cherry_dancer_opal', 'npc_cherry_dancer_peaches', 'npc_cherry_dancer_dahlia', 'npc_cherry_dancer_delilah', 'npc_cherry_dancer_sasha'],
];
const shiftOf = (crew, day) => SHIFTS[(((crew - day) % 3) + 3) % 3];
const offOf = (crew, i) => (crew * 2 + i * 3 + 1) % 7;

const check = process.argv.includes('--check');
let bad = 0, wrote = 0;
CREWS.forEach((ids, c) => ids.forEach((id, i) => {
  const file = path.join('content', 'npcs', id + '.json'), row = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sched = {};
  for (let d = 0; d < 7; d++) if (d !== offOf(c, i)) sched[DAYS[d]] = [{ ...shiftOf(c, d) }];
  const next = { ...row, work_zone_id: 'zone_mq_cherry_floor', vendor_schedule: sched }, out = canonicalJson(next);
  if (out === canonicalJson(row)) return;
  if (check) { bad++; console.log('not on the rota: ' + id); return; }
  fs.writeFileSync(file, out); wrote++;
  console.log(`${row.name}: off ${DAYS[offOf(c, i)]}`);
}));
if (check) { if (bad) process.exit(1); console.log('the rota is written'); } else console.log(wrote + ' dancers written');
