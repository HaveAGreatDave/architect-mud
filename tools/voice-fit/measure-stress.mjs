// measure-stress.mjs: which syllable of each word comes out strongest, speaker against voice.
//
//   node tools/voice-fit/measure-stress.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--words=<file>] [--list]
//
// A listener hears stress as the syllable that's longest, highest and loudest together (Fry
// 1955, 1958; for English duration and pitch weigh most, loudness least). For every word of
// two or more vowels this scores each vowel P = 1.0 log2(duration) + 0.25 (peak F0 in
// semitones) + 0.06 (level in dB), and takes the strongest. That's "heard on" the dictionary's
// stressed vowel (ORACLE's trace marks it `acc`) or not. The speaker is measured on the same
// lines against align.py's boundaries, with the stress carried over from the render word by
// word where the vowel counts agree. `--words=<file>` adds a list of words (one per line),
// each said in "Say <word> again." by the voice only. `--list` prints every miss.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { track } from './measure-flow.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const BREAK = (p) => p === '_' || p.startsWith('_') || p === 'END';

// phones [{p, start, end, acc}] -> words [[vowel phone, ...]]
export function words(phones) {
  const out = []; let w = [];
  for (const ph of phones) { if (BREAK(ph.p)) { if (w.length) out.push(w); w = []; } else if (VOW.has(ph.p)) w.push(ph); }
  if (w.length) out.push(w);
  return out;
}
function score(fr, t0, v) {
  const a = Math.round((v.start - t0) * 100), b = Math.max(a + 1, Math.round((v.end - t0) * 100));
  let st = -Infinity, db = -Infinity;
  for (let k = a; k < b && k < fr.length; k++) { if (fr[k].st != null) st = Math.max(st, fr[k].st); db = Math.max(db, fr[k].db); }
  if (!Number.isFinite(st)) st = null;
  return { dur: v.end - v.start, st, db };
}
export function judge(fr, t0, ws, stress, out, label) {
  ws.forEach((w, wi) => {
    const s = stress[wi]; if (!s || w.length < 2 || s.length !== w.length || !s.some(Boolean)) return;
    const sc = w.map(v => score(fr, t0, v));
    if (sc.some(x => x.st == null)) return;
    const P = sc.map(x => Math.log2(Math.max(0.01, x.dur)) + 0.25 * x.st + 0.06 * x.db);
    const top = P.indexOf(Math.max(...P)), want = s.indexOf(true);
    out.n++; if (top !== want) { out.miss++; out.list.push(`${label}: word ${wi + 1} [${w.map((v, i) => (i === want ? v.p.toLowerCase() + "'" : v.p)).join(' ')}] heard on ${top + 1} of ${w.length}: ${sc.map(x => `${Math.round(x.dur * 1000)}ms ${x.st.toFixed(1)}st ${x.db.toFixed(0)}dB`).join(' | ')}`); }
  });
}
const fresh = () => ({ n: 0, miss: 0, list: [] });

if (process.argv[1] && process.argv[1].endsWith('measure-stress.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const wordFile = (rest.find(r => r.startsWith('--words=')) || '').slice(8);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup();
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  const rec = readWav(WAV), align = JSON.parse(readFileSync(ALIGN, 'utf8'));
  const sp = fresh(), vo = fresh(), wl = fresh();
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) {
    const tr = []; const x = render(s.text, voice, tr);
    const ph = tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at, acc: !!t.acc }));
    const ws = words(ph), stress = ws.map(w => w.map(v => v.acc));
    judge(track(to16k(x, SR)), 0, ws, stress, vo, s.text);
    const l = align[s.id];
    if (l) {
      const sw = words(l.phones);
      if (sw.length === ws.length) judge(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), s.t0, sw, stress, sp, s.text);
    }
  }
  if (wordFile) for (const w of readFileSync(wordFile, 'utf8').split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
    const tr = []; const x = render(`Say ${w} again.`, voice, tr);
    const ph = tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at, acc: !!t.acc }));
    const ws = words(ph); if (ws.length < 3) continue;
    judge(track(to16k(x, SR)), 0, [ws[1]], [ws[1].map(v => v.acc)], wl, w);
  }
  const pc = (o) => `${o.miss}/${o.n} (${(100 * o.miss / Math.max(1, o.n)).toFixed(0)}%)`;
  console.log(`heard off the dictionary stress, Part 3: speaker ${pc(sp)}, voice ${pc(vo)}` + (wordFile ? `; word list, voice ${pc(wl)}` : ''));
  if (rest.includes('--list')) { console.log('\nvoice misses:'); for (const m of [...vo.list, ...wl.list]) console.log('  ' + m); console.log('\nspeaker misses:'); for (const m of sp.list) console.log('  ' + m); }
}
