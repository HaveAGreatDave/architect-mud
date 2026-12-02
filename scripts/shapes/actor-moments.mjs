// Moments through the day (client/shared/npc-day.js, client/game/js/panels/actor-moments.js): every moment the day
// can ask for is a clip, the day is a pure function, and nobody is stuck in one humour or one move.
// (The clips' feet are actor-feet.mjs's, which checks every standing clip.)
import { npcDay, momentAt, phaseOf } from '../../client/shared/npc-day.js';
import { MOMENT_MOVES, MOMENT_STAND_ONLY, momentClip } from '../../client/game/js/panels/actor-moments.js';
import { ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';

let fails = 0;
const fail = (m) => { fails++; console.error('FAIL', m); };
const names = new Set(ACTOR_ROOM_CLIPS.map((c) => c.name));

for (const m of MOMENT_MOVES) for (const s of ['R', 'L']) for (const z of [1, 2, 3]) {
  if (!names.has(momentClip(m, s, z, false))) fail(`no clip ${momentClip(m, s, z, false)}`);
  if (!MOMENT_STAND_ONLY.has(m) && !names.has(momentClip(m, s, z, true))) fail(`no clip ${momentClip(m, s, z, true)}`);
}

const ids = Array.from({ length: 60 }, (_, i) => 'npc_' + (1000 + i));
const BLOCK = 4 * 60 * 1000, t0 = Date.UTC(2026, 11, 2);
const seen = new Set(), phases = new Set();
let slots = 0, moments = 0;
for (const id of ids) {
  let run = 0, last = null, longest = 0;
  for (let b = 0; b < 360; b++) { // a day at 4 minutes a block
    const now = t0 + b * BLOCK, hour = (b * 4) / 60;
    const d = npcDay(id, now, hour, id.endsWith('7') ? 'bar' : '');
    const d2 = npcDay(id, now, hour, id.endsWith('7') ? 'bar' : '');
    if (JSON.stringify(d) !== JSON.stringify(d2)) fail(`${id} day not pure at block ${b}`);
    phases.add(d.phase);
    run = d.humour === last ? run + 1 : 1; last = d.humour; longest = Math.max(longest, run);
    for (let s = 0; s < 24; s++) {
      slots++;
      const m = momentAt(id, d, b * 24 + s, s % 2 === 1, MOMENT_STAND_ONLY);
      if (!m) continue;
      moments++; seen.add(m.move);
      if (s % 2 === 1 && MOMENT_STAND_ONLY.has(m.move)) fail(`${id} sat doing ${m.move}`);
    }
  }
  // (tired through the small hours is two hours and more, which is right)
  if (longest > 45) fail(`${id} in one humour for ${longest} blocks running`);
}
for (const m of MOMENT_MOVES) if (!seen.has(m)) fail(`move ${m} never drawn`);
for (const p of ['small', 'waking', 'morning', 'midday', 'afternoon', 'evening', 'late', 'working']) if (!phases.has(p)) fail(`phase ${p} never reached`);
const share = moments / slots;
if (share < 0.1 || share > 0.4) fail(`moments are ${(share * 100).toFixed(1)}% of slots`);
if (phaseOf(3) !== 'small' || phaseOf(12, 'shop') !== 'working') fail('phaseOf');
if (fails) { console.error(`actor-moments: ${fails} failure(s)`); process.exit(1); }
