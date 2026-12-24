// The callers on camera: writes the eight booth sequences (content/media_graphics/seq_*_booth_*.json) from
// the conversations in scripts/content/booth/. WRITES CONTENT; `npm run content:import` loads it.
//
//   node scripts/content/build-booth-shows.mjs            write them
//   node scripts/content/build-booth-shows.mjs --check    say what would change, write nothing
//   node scripts/content/build-booth-shows.mjs --force    write over one the Studio has edited
//
// Each row carries `built`, a hash of what this wrote. One edited since in the Broadcast Studio no longer
// matches it, and is left alone and named: move the edit into scripts/content/booth/ or pass --force.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { canonicalJson, CONTENT_DIR } from './lib.mjs';
import { talkFromText, checkSequence, resolveSet } from '../../client/shared/sequence.js';
import { DEADBALL } from './booth/deadball.mjs';
import { PUCK } from './booth/clusterpuck.mjs';

const CHECK = process.argv.includes('--check'), FORCE = process.argv.includes('--force');
const hashOf = ({ built, ...doc }) => createHash('sha1').update(canonicalJson(doc)).digest('hex').slice(0, 12);

// Where the camera goes from turn to turn when a turn doesn't say (sequence.js `coverage`): mostly the man
// talking, with the two of them together often enough that one's seen listening.
const COVERAGE = {
  pbp: [{ cam: 'cam2', frame: 'medium', move: 'drift' }, { cam: 'cam1', frame: 'two', on: ['pbp', 'col'] }, { cam: 'cam2', frame: 'close', move: 'push' }],
  col: [{ cam: 'cam3', frame: 'medium', move: 'drift' }, { cam: 'cam3', frame: 'close', move: 'push' }, { cam: 'cam1', frame: 'two', on: ['pbp', 'col'] }],
};

const setOf = (id) => JSON.parse(JSON.parse(readFileSync(join(CONTENT_DIR, 'media_graphics', `${id}.json`), 'utf8')).content);

let wrote = 0, held = 0, bad = 0;
for (const show of [DEADBALL, PUCK]) {
  for (const when of ['open', 'break', 'cut', 'end']) {
    const { name, beats } = show[when], id = `${show.prefix}_${when}`, file = join(CONTENT_DIR, 'media_graphics', `${id}.json`);
    const doc = {
      kind: 'sequence', format: 1, id, name, set: show.set, clear: true, stingText: show.stingText,
      roles: { pbp: { mark: 'pbp', label: 'Play-by-play' }, col: { mark: 'col', label: 'Colour' } },
      wall: 'feed', wallText: '{venue}', wallSub: '{show}', coverage: COVERAGE,
      beats: beats.map(({ talk, ...b }) => {
        const t = talkFromText(talk);
        for (const c of t) for (const u of c.turns) if (!u.role || u.unknown) { bad++; console.error(`${id} ${b.id}: ${u.unknown ? `no such tag ${u.unknown.join(' ')}` : 'no speaker'} on "${u.text}"`); }
        return { ...b, talk: t };
      }),
    };
    for (const e of checkSequence(doc, resolveSet(setOf(show.set), setOf))) { bad++; console.error(`${id}: ${typeof e === 'string' ? e : e.message || JSON.stringify(e)}`); }
    const row = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null, was = row ? JSON.parse(row.content) : null;
    if (was?.built && hashOf(was) !== was.built && !FORCE) { held++; console.log(`${id}: edited since this last wrote it, left alone (--force writes over it)`); continue; }
    doc.built = hashOf(doc);
    if (was?.built === doc.built && hashOf(was) === doc.built) continue;
    const now = String(Math.floor(Date.now() / 1000));
    if (!CHECK && !bad) writeFileSync(file, canonicalJson({ ...(row || { created_at: now, description: '', tags: [] }), id, name, type: 'sequence', content: JSON.stringify(doc), updated_at: now }));
    wrote++;
    const talks = doc.beats.flatMap((b) => b.talk);
    console.log(`${id}: ${doc.beats.length} beats, ${talks.length} conversations, ${talks.reduce((n, c) => n + c.turns.length, 0)} lines`);
  }
}
console.log(`${wrote} ${CHECK ? 'would change' : 'written'}, ${held} left alone, ${bad} wrong`);
process.exitCode = bad ? 1 : 0;
