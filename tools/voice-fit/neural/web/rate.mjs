#!/usr/bin/env node
// rate.mjs: serves a blind rating test (ladder.mjs makes one), and scores it.
//
//   node tools/voice-fit/neural/web/rate.mjs <test dir> [--port 5659]   serve it
//   node tools/voice-fit/neural/web/rate.mjs <test dir> --score         means, and the steps between them
//
// ddsp/listen.mjs asks which of two is better; this asks how good each of several is, from 1 to 5, so the size of a
// difference shows. The page (rate.html) is sent sets.json only. Each sentence's ratings are kept in answers.json as
// they're made. key.json, which says what each clip is, is read only by --score.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), DIR = args[0];
if (!DIR || DIR.startsWith('--')) { console.error('usage: rate.mjs <test dir> [--port N] [--score]'); process.exit(2); }
const json = (f, d) => (existsSync(join(DIR, f)) ? JSON.parse(readFileSync(join(DIR, f), 'utf8')) : d);
const { sets } = json('sets.json');

// A step's range is a bootstrap over sentences: the four clips of one are heard side by side, so they stay together.
export function score(key, meta, answers) {
  const rows = Object.entries(answers).filter(([n, a]) => key[n] && a.ratings.every(r => r >= 1))
    .map(([n, a]) => Object.fromEntries(key[n].clips.map((k, i) => [k, a.ratings[i]])));
  const mean = (f, R = rows) => R.reduce((s, r) => s + f(r), 0) / R.length;
  if (!rows.length) return { n: 0, means: {}, steps: [] };
  let q = 1; const rnd = () => (q = q * 48271 % 2147483647) / 2147483647;
  const range = (f) => { const m = Array.from({ length: 4000 }, () => mean(f, rows.map(() => rows[Math.floor(rnd() * rows.length)]))).sort((a, b) => a - b); return [m[100], m[3899]]; };
  return { n: rows.length, means: Object.fromEntries(meta.order.map(k => [k, mean(r => r[k])])),
    steps: meta.order.slice(1).map((k, i) => { const f = r => r[meta.order[i]] - r[k]; return { from: meta.order[i], to: k, drop: mean(f), range: range(f) }; }) };
}

if (args.includes('--score')) {
  const key = json('key.json'), meta = json('meta.json'), ans = json('answers.json', {}), s = score(key, meta, ans);
  console.log(`${s.n} of ${sets.length} sentences rated`);
  if (!s.n) process.exit(0);
  for (const k of meta.order) console.log(`${meta.names[k].padEnd(40)} ${s.means[k].toFixed(2)}`);
  console.log('\nLost at each step, with a 95% range:');
  for (const t of s.steps) console.log(`${`${t.from} to ${t.to}`.padEnd(40)} ${t.drop.toFixed(2)}  (${t.range.map(x => x.toFixed(2)).join(' to ')})`);
  const notes = Object.entries(ans).filter(([, a]) => a.note);
  if (notes.length) console.log('\nNotes:\n' + notes.map(([n, a]) => `${key[n].line}, played as ${key[n].clips.map((k, i) => `${'ABCDEFGH'[i]} ${k}`).join(', ')}: ${a.note}`).join('\n'));
  process.exit(0);
}

const port = +(args[args.indexOf('--port') + 1] || 0) || 5659;
createServer((req, res) => {
  const url = req.url.split('?')[0], send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  if (req.method === 'POST' && url === '/answer') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      try {
        const { n, ratings, note } = JSON.parse(body), set = sets.find(s => s.n === n);
        if (!set || !Array.isArray(ratings) || ratings.length !== set.clips.length || !ratings.every(r => r === 0 || [1, 2, 3, 4, 5].includes(r))) throw new Error('bad answer');
        const all = json('answers.json', {}); all[n] = { ratings, note: String(note || '').slice(0, 500), at: new Date().toISOString() };
        writeFileSync(join(DIR, 'answers.json'), JSON.stringify(all, null, 1));
        send(200, 'application/json', '{"ok":true}');
      } catch (e) { send(400, 'text/plain', String(e.message)); }
    });
    return;
  }
  if (url === '/') return send(200, 'text/html; charset=utf-8', readFileSync(join(HERE, 'rate.html')));
  if (url === '/sets.json') return send(200, 'application/json', readFileSync(join(DIR, 'sets.json')));
  if (url === '/answers.json') return send(200, 'application/json', JSON.stringify(json('answers.json', {})));
  if (/^\/wav\/[0-9a-f]+\.wav$/.test(url) && existsSync(join(DIR, url))) return send(200, 'audio/wav', readFileSync(join(DIR, url)));
  send(404, 'text/plain', 'not found');
}).listen(port, '127.0.0.1', () => console.log(`rating test on http://localhost:${port}`));
