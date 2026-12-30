// Compile an action film's .bsm into its media_broadcasts row and its reel, the 3-D picture that goes with it.
//
//   node scripts/content/build-film.mjs hard-landing            write both
//   node scripts/content/build-film.mjs hard-landing --check    write nothing, fail if what's there is out of date
//   node scripts/content/build-film.mjs hard-landing --shots           the shots it had to move, and what was in the way
//   node scripts/content/build-film.mjs hard-landing --used     what the film uses of the movie maker, and what it doesn't
//
// scripts/content/films/<name>.mjs says what the script can't: everybody's looks, the poses keyed by hand and the numbers
// the news shows. The reel is `filmFromBsm` (client/shared/film-reel.js), covered and timed, and its beats are named after
// the script's nodes, so run this again after every edit to the script. An edit made to the reel in the Broadcast Studio
// is overwritten by the next run: put it in the script or the film's module.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { canonicalJson } from './lib.mjs';
import { parseDoc, resolveSet, checkSequence, GFX, CUTS, MOVES, FRAMES, ANGLES } from '../../client/shared/sequence.js';
import { filmFromBsm, coverFilm, timeReel } from '../../client/shared/film-reel.js';
import { createSight } from '../../client/shared/film-sight.js';
import { buildSet } from '../../client/game/js/panels/gl/set-mesh.js';
import { createMovers } from '../../client/game/js/panels/gl/set-action.js';
import { createBatch } from '../../client/game/js/panels/gl/ballpark-mesh.js';
import { checkCues, statesOf, useStrikes, CUES, HELD, WEARS, GAITS, STUNTS, BLOWS, EFFECTS, BURNS, SIZES, LIGHTS, POSES, PARTS, VEHICLES } from '../../client/shared/stage-action.js';
import { STRIKES } from '../../client/game/js/panels/fight-strike.js';
import { MOODS } from '../../client/shared/expressions.js';

useStrikes(STRIKES);
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// what's in the way of a camera, off the set's own mesh and its moving parts
export function filmSight() {
  const movers = new Map();
  return createSight({
    build: (set) => { const { room } = buildSet(set); return [room.solid, room.textured, room.screen].filter((b) => b?.data); },
    moving: (set, S) => { let m = movers.get(set); if (!m) movers.set(set, m = createMovers(set)); const b = createBatch(4096); m.draw(b, createBatch(256), S, []); return [b]; },
  });
}

// everything a film's made of, from the files: the gate reads this too
export async function buildFilm(which) {
  const F = await import(`./films/${which}.mjs`), src = `data/scripts/${which.replace(/-/g, '_')}.bsm`;
  const compileBsm = new Function(`${rd('client/devpanel/js/bsm-compiler.js')}; return compileBsm;`)();
  const c = compileBsm(rd(src).replace(/\r\n/g, '\n')), errs = [], docs = {};
  if (c.meta.type !== 'film') errs.push(`@type is ${c.meta.type}, expected film`);
  if (c._debug.unknownDirectives.length) errs.push(`unknown directives: ${c._debug.unknownDirectives.join(' | ')}`);
  if (c._debug.unresolvedSpeakers?.length) errs.push(`unresolved speakers: ${c._debug.unresolvedSpeakers.map((s) => s.label).join(', ')}`);
  for (const f of fs.readdirSync(path.join(ROOT, 'content/media_graphics'))) {
    if (!/^(set|tpl)_/.test(f)) continue;
    const d = parseDoc(JSON.parse(rd(`content/media_graphics/${f}`)).content);
    if (d?.kind === 'set') docs[d.id] = d;
  }
  const moved = [];
  const { seq, problems } = filmFromBsm(c, { id: F.reelId, name: F.name, airs: F.id });
  errs.push(...problems);
  const sets = {};
  for (const b of seq.beats) if (b.set && !sets[b.set]) { if (docs[b.set]) sets[b.set] = resolveSet(docs[b.set], (k) => docs[k]); else errs.push(`no set called ${b.set}`); }
  if (F.data) seq.data = F.data;
  for (const [r, figure] of Object.entries(F.looks || {})) { if (seq.roles[r]) seq.roles[r].figure = figure; else errs.push(`a look for ${r}, who isn't in the film`); }
  const byId = new Map(seq.beats.map((b) => [b.id, b]));
  if (byId.size !== seq.beats.length) errs.push(`two beats share a name: ${seq.beats.map((b) => b.id).filter((k, i, a) => a.indexOf(k) !== i).join(', ')}`);
  for (const [k, p] of Object.entries(F.poses || {})) { const b = byId.get(k); if (b) { if (Object.keys(p).length) b.pose = p; } else errs.push(`a pose for ${k}, and no beat called that`); }
  if (!errs.length || seq.beats.length) {
    coverFilm(seq, sets, { sight: filmSight(), keep: new Set(F.keep || []), moved: (b, why, was, now) => moved.push(`${b.id}: ${why}${was === now ? ' and nowhere better' : ''}`) });
    timeReel(seq, sets);
  }
  const states = statesOf(seq.beats, sets, seq.set);
  seq.beats.forEach((b, i) => { const set = sets[states[i].set]; if (set) for (const e of checkCues(b, seq, set, states[i])) errs.push(`${b.id}: ${e}`); });
  for (const e of checkSequence(seq, sets[seq.set], sets)) if (!errs.includes(e)) errs.push(e);
  const secs = seq.beats.reduce((n, b) => n + b.secs, 0);
  return { F, c, seq, sets, states, errs, secs, src, moved };
}

// What of the movie maker the film uses: { table: { used, not } }.
export function usedBy(seq, c) {
  const cues = seq.beats.flatMap((b) => b.cues || []), of = (f) => new Set(f.filter(Boolean)), out = {};
  const row = (name, all, got) => { const g = got instanceof Set ? got : of(got); out[name] = { used: all.filter((k) => g.has(k)), not: all.filter((k) => !g.has(k)) }; };
  const pick = (k, field) => cues.filter((q) => q.k === k).map((q) => q[field]);
  row('cues', Object.keys(CUES), cues.map((q) => q.k));
  row('held', Object.keys(HELD), pick('give', 'what'));
  row('footwear', Object.keys(WEARS), pick('wear', 'what'));
  row('gaits', Object.keys(GAITS), pick('move', 'how'));
  row('stunts', Object.keys(STUNTS), [...pick('stunt', 'do'), ...cues.filter((q) => q.down).map(() => 'drop')]);
  row('blows', Object.keys(BLOWS), pick('fight', 'do'));
  row('effects', Object.keys(EFFECTS), pick('fx', 'do'));
  row('fire and smoke', Object.keys(BURNS), pick('burn', 'do'));
  row('sizes', Object.keys(SIZES), cues.map((q) => q.size));
  row('lighting', Object.keys(LIGHTS), pick('light', 'do'));
  row('poses', Object.keys(POSES).filter(Boolean), pick('place', 'pose'));
  row('blood', Object.keys(PARTS), pick('blood', 'part'));
  row('vehicles', Object.keys(VEHICLES), pick('drive', 'kind'));
  row('graphics', Object.keys(GFX), seq.beats.flatMap((b) => (b.gfx || []).map((g) => g.kind)));
  row('cuts', Object.keys(CUTS), seq.beats.map((b) => b.shot.cut));
  row('moves', Object.keys(MOVES), seq.beats.map((b) => b.shot.move));
  row('framings', Object.keys(FRAMES), seq.beats.map((b) => b.shot.frame));
  row('angles', Object.keys(ANGLES).filter(Boolean), seq.beats.map((b) => b.shot.angle));
  row('moods', [...MOODS], seq.beats.flatMap((b) => Object.values(b.face || {}).map((f) => (typeof f === 'string' ? f : f.m))).concat('neutral'));
  row('a beat has', ['say', 'note', 'cues', 'gfx', 'face', 'act', 'pose', 'dress', 'screens', 'wallText', 'set', 'hold'], seq.beats.flatMap((b) => Object.keys(b).filter((k) => b[k] != null)));
  row('a shot has', ['round', 'roll', 'focus', 'angle', 'speed', 'cut'], seq.beats.flatMap((b) => Object.keys(b.shot)));
  if (c) row('the script has', ['title_card', 'act_card', 'lower_third', 'letterbox', 'fade', 'intermission', 'credits', 'music'], Object.values(c.broadcastGraph.nodes).map((n) => (n.type === 'overlay' ? n.overlayType : n.type)));
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2), which = args.find((a) => !a.startsWith('--')), check = args.includes('--check');
  if (!which) { console.error('usage: build-film.mjs <name> [--check | --used]'); process.exit(1); }
  const { F, c, seq, errs, secs, src, moved } = await buildFilm(which);
  if (args.includes('--shots')) for (const m of moved) console.log(`moved ${m}`);
  if (args.includes('--used')) { for (const [k, v] of Object.entries(usedBy(seq, c))) console.log(`${k}: ${v.used.length} of ${v.used.length + v.not.length}${v.not.length ? `, not ${v.not.join(' ')}` : ''}`); }
  if (errs.length) { for (const e of errs.slice(0, 80)) console.error(`x ${src}: ${e}`); console.error(`${errs.length} problem(s)`); process.exit(1); }
  const files = [], at = '1798400000', bc = path.join(ROOT, `content/media_broadcasts/${F.id}.json`), old = fs.existsSync(bc) ? JSON.parse(fs.readFileSync(bc, 'utf8')) : {};
  const f = c.filmScript || {};
  files.push([bc, {
    ...old, acted: false, broadcast_graph: c.broadcastGraph, category: 'film', channel_id: c.meta.channel || old.channel_id, created_by: null, description: F.description, enabled: 1, fallback_messages: [],
    film_meta: { airDays: null, airSlots: null, ...(old.film_meta || {}), cast: (f.cast || []).map(({ label, name, role }) => ({ label, name, role })), director: f.director || '', presents: f.presents || '', rating: f.rating || '', runtime: c.meta.length, theme: f.theme || '', title: f.title || c.meta.titlecard || '' },
    gameshow_pools: null, id: F.id, loop: 1, message_interval: 5, messages: [], morning_pools: null, name: c.meta.name, news_pools: null, override_duration: c.meta.length, playback_mode: 'film', sermon_pools: null, sports_pools: null, tags: F.tags || [], talkshow_pools: null, updated_at: at, weather_pools: null,
  }]);
  for (const a of c.assets) files.push([path.join(ROOT, `content/media_graphics/${a.id}.json`), { content: a.content, created_at: at, description: '', id: a.id, name: a.name, tags: [], type: a.type, updated_at: at }]);
  files.push([path.join(ROOT, `content/media_graphics/${F.reelId}.json`), { content: JSON.stringify(seq), created_at: at, description: `${F.name}: the picture, beat by beat. Written from ${src} by scripts/content/build-film.mjs.`, id: F.reelId, name: `${F.name}: the reel`, tags: ['film'], type: 'sequence', updated_at: at }]);
  let stale = 0;
  for (const [p, row] of files) {
    const text = canonicalJson(row), was = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : '';
    if (was === text) continue;
    stale++;
    if (check) console.error(`x ${path.relative(ROOT, p)} isn't what ${src} builds: run node scripts/content/build-film.mjs ${which}`); else fs.writeFileSync(p, text);
  }
  if (check && stale) process.exit(1);
  console.log(`ok ${F.id}: ${seq.beats.length} beats, ${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')} of picture, ${Object.keys(c.broadcastGraph.nodes).length} nodes, ${Object.keys(seq.roles).length} roles${check ? '' : `, ${stale} file(s) written`}`);
}
