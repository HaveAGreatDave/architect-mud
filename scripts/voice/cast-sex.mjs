// Everybody who speaks is a man or a woman on record, and sounds it: `node scripts/voice/cast-sex.mjs`
//
// The voice is picked off the speaker's name. With no sex to go with it, it's a coin flip, and about half the city had
// the wrong one until 2026-12-27 (Jerry Rosenberg, on TV, had a woman's). The game sends the sex with the line
// (server/engine/speaker.js, plugins/broadcast `_sexOnAir`); this holds the content to having one to send.
//
// WHAT IT GUARDS, from the files alone:
//   - every NPC has a `sex`, but for the machines
//   - so has everybody who says a line in a broadcast: their NPC's, the script's (::cast's fourth column, or
//     `@look <id> male`), a set's `looks`, or what the name says ("Mr Prosser")
//   - a talk show's guests, a service's celebrants and a news programme's team, the same way
//   - no man's voice is up in a woman's register, whatever his name rolls
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { personaSex } from '../../plugins/broadcast/sequences.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = (d) => readdirSync(join(ROOT, 'content', d)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(ROOT, 'content', d, f), 'utf8')));
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();
let fails = 0;
const check = (label, ok) => { if (!ok) { fails++; console.error(`  x ${label}`); } };

// Things that talk and aren't anybody.
const MACHINES = new Set(['helpbot', 'maintenance bot', 'the building']);
const lc = (s) => String(s || '').trim().toLowerCase();

const npcs = dir('npcs'), byId = new Map(npcs.map((n) => [n.id, n])), byName = new Map(npcs.map((n) => [lc(n.name), n])), looks = new Map();
for (const g of dir('media_graphics')) {
  let c = g.content; if (typeof c === 'string') { if (!c.includes('"looks"')) continue; try { c = JSON.parse(c); } catch { continue; } }
  for (const [k, v] of Object.entries(c?.looks || {})) if (v?.sex) looks.set(lc(k), v.sex);
}
for (const n of npcs) check(`${n.name} (content/npcs/${n.id}.json) has no \`sex\``, n.sex || n.flags?.camera_droid || n.flags?.droid || /\b(droid|drone|robot|bot)\b/i.test(`${n.name} ${n.description}`));

const known = (id, name, own = new Map()) => own.get(id) || own.get(lc(name)) || byId.get(id)?.sex || byName.get(lc(name))?.sex || looks.get(lc(name)) || personaSex({ name });
const men = new Set(npcs.filter((n) => n.sex === 'male').map((n) => n.name));
let onAir = 0;
for (const b of dir('media_broadcasts')) {
  const nodes = Object.values(b.broadcast_graph?.nodes || {}).map((n) => ({ ...n, ...(n.data || {}) })), own = new Map(), seen = new Set();
  for (const n of nodes) if (n.type === 'staging' && n.look?.sex) own.set(n.npc_id || lc(n.name), n.look.sex);
  const speaks = (id, name) => {
    if (seen.has(id || name)) return; seen.add(id || name); onAir++;
    const sex = known(id, name, own); if (sex === 'male') men.add(name);
    check(`${name} speaks in ${b.id} and nothing says whether it's a man or a woman: give them a sex in the script (docs/bsm-format.md, ::cast) and the row`, sex || MACHINES.has(lc(name)));
  };
  const nice = (id) => id.replace(/^npc_/, '').replace(/_/g, ' ');
  for (const n of nodes) {
    if (n.type === 'npc_anchor' && n.npc_id) speaks(n.npc_id, n.display || byId.get(n.npc_id)?.name || nice(n.npc_id));
    const said = n.type === 'say' && /^(.+?) says, "/.exec(n.text || ''); if (said) speaks(null, said[1]);
  }
  for (const g of b.talkshow_pools?.guests || []) check(`${g.name}, a guest in ${b.id}, has no sex`, known(null, g.name) || personaSex(g));
  for (const [pool, keys] of [['sermon_pools', ['celebrants', 'verger']], ['news_pools', ['anchors', 'reporters', 'announcer']], ['sports_pools', ['announcer']]])
    for (const k of keys) for (const name of [].concat(b[pool]?.[k] || [])) if (name) speaks(null, typeof name === 'string' ? name : name.name);
}

globalThis.window = globalThis.window || globalThis;
load('client/shared/audio-engine.js');
const voiceFor = globalThis.AudioEngine._voiceFor;
// 145 Hz is where the engine itself calls a voice a woman's (sibylFor)
for (const name of men) { const f0 = voiceFor(name, 'male').f0; check(`${name} is a man at ${Math.round(f0)} Hz`, f0 < 145); }

console.log(fails ? `${fails} failed` : `cast-sex: ok (${npcs.length} NPCs, ${onAir} on air, ${men.size} men)`);
process.exit(fails ? 1 : 0);
