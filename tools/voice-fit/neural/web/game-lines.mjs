// game-lines.mjs: ORACLE's plans of the game's own lines, as the game makes them, for tunesmall.py to practise on.
//
//   node tools/voice-fit/neural/web/game-lines.mjs <out file> [part of]
//
// What people in content/npcs say and what's said in data/scripts/*.bsm, each by a made-up name, so by whichever voice
// that name rolls. Writes <out>.json, [name, sounds, speaker mix] a line, and <out>.f32, tune.js's COLS numbers a sound.
// The lines ddsp/gate-set.json holds are left out, since they're what the words are checked on.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, gameVoice } from './game-voice.mjs';
import { features } from '../../../../client/shared/sibyl/tune.js';

const [, , OUT, PART = 0, OF = 1] = process.argv, said = new Set(), KEYS = new Set(['text', 'say', 'line', 'lines', 'banter', 'greeting', 'known', 'familiar', 'first', 'chatter']);
const walk = (o, k) => { if (typeof o === 'string') { if (KEYS.has(k)) for (const m of o.matchAll(/["“]([^"“”]{2,240})["”]/g)) said.add(m[1].trim()); } else if (Array.isArray(o)) o.forEach(x => walk(x, k)); else if (o) for (const [a, b] of Object.entries(o)) walk(b, a); };
for (const f of readdirSync(join(ROOT, 'content/npcs'))) walk(JSON.parse(readFileSync(join(ROOT, 'content/npcs', f), 'utf8')));
for (const f of readdirSync(join(ROOT, 'data/scripts')).filter(f => f.endsWith('.bsm'))) {
  const L = readFileSync(join(ROOT, 'data/scripts', f), 'utf8').split(/\r?\n/);
  L.forEach((q, i) => { if (/^[A-Z][\w .'-]{1,40}:$/.test(q)) for (let j = i + 1; L[j] && !/^[A-Z][\w .'-]{1,40}:$|^::/.test(L[j]); j++) if (/^[A-Z'"].*[a-z].*[.?!…]$/.test(L[j]) && L[j].length < 260) said.add(L[j].replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, '').trim()); });
}
for (const l of JSON.parse(readFileSync(join(ROOT, 'tools/voice-fit/ddsp/gate-set.json'), 'utf8')).lines) said.delete(l.text.trim());
const T = [...said].filter(t => /[a-z]/i.test(t) && !/[{}<>_$]/.test(t)), g = await gameVoice(join(ROOT, 'client/shared/sibyl/voice.bin')), { track, phones } = g.v.meta, ix = new Map(phones.map((p, i) => [p, i])), idx = [], rows = [];
let bad = 0;
T.forEach((t, i) => {
  if (i % OF !== +PART) return;
  try {
    const j = g.plan(`Somebody ${i % 997}`, t, { sex: i % 2 ? 'male' : 'female', accent: i % 11 === 0 ? 'rp' : undefined }), F = features(j.line, track.length, track.indexOf('av'), p => ix.get(p) ?? 0);
    if (F.length < 3 || F.length > 254) return;
    idx.push([`game_${i}`, F.length, j.mix.map(([k, w]) => [g.v.speakers[k], +w.toFixed(3)])]); rows.push(Float32Array.from(F.flat()));
  } catch { bad++; }
});
const n = rows.reduce((s, r) => s + r.length, 0), all = new Float32Array(n); let at = 0; for (const r of rows) { all.set(r, at); at += r.length; }
writeFileSync(OUT + '.f32', Buffer.from(all.buffer)); writeFileSync(OUT + '.json', JSON.stringify(idx));
console.log(`${T.length} lines in the game, ${idx.length} planned, ${bad} it couldn't say, ${n / 7} sounds`);
process.exit(0);
