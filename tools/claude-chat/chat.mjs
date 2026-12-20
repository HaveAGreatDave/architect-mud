#!/usr/bin/env node
// The Claude session's end of the F1 chat (README.md beside this file).
//
//   node tools/claude-chat/chat.mjs wait            block until there are unread notes, print them, exit
//   node tools/claude-chat/chat.mjs say "text"      a progress line in the game's chat window
//   node tools/claude-chat/chat.mjs say --done "…"  the same, and the note is finished with
//   node tools/claude-chat/chat.mjs history [n]     the last n messages, read or not
//
// `say -` reads the text from stdin. `wait --take` takes over from another session.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { CHAT_DIR, LISTENER_FRESH_MS, appendLog, readJson, readLog, writeJson } from '../../server/dev-chat.js';

const [cmd, ...args] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function print(row) {
  const out = [`── ${row.from === 'player' ? 'note' : 'reply'} ${row.n} · ${row.at} ──`, row.text || '(no text)'];
  if (row.shot) out.push(`screenshot: ${join(CHAT_DIR, row.shot)}`);
  if (row.state) {
    const s = readJson(row.state, {});
    out.push(`state: ${join(CHAT_DIR, row.state)}`);
    const z = s.zone;
    if (z) out.push(`where: ${z.name || ''} (${z.id || z})`);
    if (s.pointer) out.push(`under the pointer: ${s.pointer.path}${s.pointer.text ? ` "${s.pointer.text}"` : ''}`);
    if (s.captureNotes?.length) out.push(`about the screenshot: ${s.captureNotes.join(' ')}`);
    if (s.errors?.length) out.push(`recent client errors: ${s.errors.length}, the last "${s.errors.at(-1).message}"`);
  }
  console.log(out.join('\n') + '\n');
}

async function wait() {
  const token = randomUUID();
  const held = readJson('listener.json', null);
  if (held && Date.now() - held.at < LISTENER_FRESH_MS && !args.includes('--take')) {
    console.log('Another session is already listening to the game chat. Run `wait --take` to take over from it.');
    process.exit(3);
  }
  for (let i = 0; ; i++) {
    if (i % 4 === 0) {
      const now = readJson('listener.json', null);
      if (i && now && now.token !== token && Date.now() - now.at < LISTENER_FRESH_MS) {
        console.log('Another session took over the game chat. Stop listening.');
        process.exit(3);
      }
      writeJson('listener.json', { token, pid: process.pid, at: Date.now() });
    }
    const rows = readLog();
    const { n } = readJson('cursor.json', { n: 0 });
    const unread = rows.filter((r) => r.n > n && r.from === 'player');
    if (unread.length) {
      unread.forEach(print);
      writeJson('cursor.json', { n: unread.at(-1).n });
      writeJson('listener.json', { token, at: 0 });
      return;
    }
    await sleep(500);
  }
}

if (cmd === 'wait') await wait();
else if (cmd === 'say') {
  const done = args.includes('--done');
  const words = args.filter((a) => a !== '--done');
  const text = (words[0] === '-' ? readFileSync(0, 'utf8') : words.join(' ')).trim();
  if (!text) { console.error('say what?'); process.exit(1); }
  appendLog({ from: 'claude', text, ...(done ? { done: true } : {}) });
} else if (cmd === 'history') readLog().slice(-(Number(args[0]) || 10)).forEach(print);
else { console.error('usage: chat.mjs wait [--take] | say [--done] <text | -> | history [n]'); process.exit(1); }
