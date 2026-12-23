// THE FORWARD-VIEW GATE: every control in every seat, from the head-level straight-ahead view. A control
// fails when any of it is off the frame, when more than a tenth of its hit circle is behind something nearer,
// when another control's circle crosses it, or when it's under 24 px across on a 1280 by 720 frame. A line of
// lettering fails when over a quarter of it is behind something. See forward-view.mjs for the measurement.
//
// ⚠ A RATCHET WHILE THE FLEET IS WORKED THROUGH: cockpit-forward.json holds each seat's count by rule, a count
// that rises fails, and `--update` locks in a fall. The aim is an empty file.
// Run: node scripts/shapes/cockpit-forward.mjs [--table] [--seat <id>] [--update]
import { readFileSync, writeFileSync } from 'node:fs';
import { SEATS } from '../../tools/modelshop/seat-list.js';
import { measureSeat, faultsOf, exempt } from './forward-view.mjs';

const URL_ = new URL('./cockpit-forward.json', import.meta.url);
const args = process.argv.slice(2), UPDATE = args.includes('--update'), TABLE = args.includes('--table');
const only = args.includes('--seat') ? args[args.indexOf('--seat') + 1] : null;
let base = {};
try { base = JSON.parse(readFileSync(URL_, 'utf8')); } catch { base = {}; }
const RULES = ['outside', 'covered', 'overlap', 'small', 'label'];
let fails = 0, improved = 0, total = 0, controls = 0, seats = 0, exempted = 0;
const now = {};
if (TABLE) console.log('seat'.padEnd(24) + 'ctl  ' + RULES.map((r) => r.padStart(8)).join(''));
for (const s of SEATS) {
  if (only && s.id !== only) continue;
  const M = measureSeat(s);
  if (!M) { console.log('  FAIL  ' + s.id + ': no interior'); fails++; continue; }
  seats++; controls += M.controls.length; exempted += M.controls.filter(exempt).length;
  const F = faultsOf(M), count = {};
  for (const r of RULES) { const n = F.filter((f) => f.rule === r).length; if (n) count[r] = n; }
  total += F.length;
  if (F.length) now[s.id] = count;
  if (TABLE) console.log(s.id.padEnd(24) + String(M.controls.length).padEnd(5) + RULES.map((r) => String(count[r] || '.').padStart(8)).join(''));
  if (only) for (const f of F) console.log('  ' + f.rule.padEnd(8) + ' ' + f.msg);
  const was = base[s.id] || {};
  for (const r of RULES) {
    const a = count[r] || 0, b = was[r] || 0;
    if (a < b) improved++;
    if (a > b && !UPDATE && !TABLE) { fails++; console.log('  FAIL  ' + s.id + ': ' + a + ' ' + r + ' (the ratchet allows ' + b + '): ' + F.filter((f) => f.rule === r).slice(0, 6).map((f) => f.msg).join('; ')); }
  }
}
if (seats < (only ? 1 : 40)) { fails++; console.log('  FAIL  only ' + seats + ' seats measured'); }
console.log('    ' + seats + ' seats · ' + controls + ' controls (' + exempted + ' exempt) · ' + total + ' faults in the forward view');
if (UPDATE && !only) { writeFileSync(URL_, JSON.stringify(now, null, 2) + '\n'); console.log('    cockpit-forward.json rewritten'); }
else if (improved && !TABLE) console.log('    ' + improved + ' counts have fallen: run with --update to lock them in');
process.exit(fails && !TABLE ? 1 : 0);
