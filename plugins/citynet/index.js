// The city net, phase 1: a computer's desktop, its 8-bit shell, the drive, and dialling a board.
// See docs/proposals/city-net.md.
//
// A terminal is a furniture row with `flags.terminal`: { drive: <net_nodes id>, line: true|false }.
// Boards and drives are `net_nodes` content, read off content/net_nodes at boot (bootSource 'files'),
// so nothing here queries the database. A session is RAM only: who's at which machine, on which
// screen, which node, and the 40-column buffer. Every line the CRT panel sends is the ordinary
// verb `net <line>`, so the text rung gets the same screens in the log.
import { readdir, readFile } from 'fs/promises';
import { scrypt, randomBytes, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getZoneFurniture } from '../../server/engine/world.js';
import { on } from '../../server/engine/events.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { push, rule, wrap, COLS } from './screen.js';
import { dbStore } from './store.js';
import { PROGRAMS } from './programs.js';
import { camerasOf, paintDirectory, paintFeed, PAGE as CAM_PAGE, ENHANCE_MAX } from './cameras.js';
import { isGuest } from '../../server/engine/guest.js';

const NODES_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../content/net_nodes');

// ── Nodes ────────────────────────────────────────────────────────────────────
const nodes = new Map();          // id -> node
const byNumber = new Map();       // digits -> board node

export const digits = s => String(s ?? '').replace(/\D/g, '');

export function indexNodes(list) {
  nodes.clear(); byNumber.clear();
  for (const n of list) {
    if (!n?.id) continue;
    const node = { ...(n.data || {}), id: n.id, kind: n.kind, number: n.number || null, name: n.name };
    node.baud = Number(node.baud) || 2400;
    nodes.set(n.id, node);
    if (node.kind === 'board' && node.number) byNumber.set(digits(node.number), node);
  }
}

async function loadNodes() {
  try {
    const files = (await readdir(NODES_DIR)).filter(f => f.endsWith('.json'));
    const list = await Promise.all(files.map(async f => JSON.parse(await readFile(join(NODES_DIR, f), 'utf8'))));
    indexNodes(list);
  } catch (e) {
    console.warn('[citynet] no nodes loaded:', e.message);
  }
}
await loadNodes();

// ── Terminals in a room ──────────────────────────────────────────────────────
export function pickTerminal(furniture, hint) {
  const ts = (furniture || []).filter(f => f?.flags?.terminal);
  if (!ts.length) return null;
  const h = String(hint || '').toLowerCase().trim();
  if (!h || ['computer', 'pc', 'terminal'].includes(h)) return ts[0];
  return ts.find(f => f.name?.toLowerCase().includes(h) || String(f.flags.aliases || '').toLowerCase().includes(h)) || null;
}

// ── Sessions ─────────────────────────────────────────────────────────────────
const sessions = new Map();       // playerId -> session

export function newSession(furn, zone, who = {}) {
  const t = furn.flags.terminal || {};
  return {
    furnId: furn.id, name: furn.name, zone, page: furn.flags.look?.screen || 'desktop',
    playerId: who.id || null, player: who.player || null, guest: !!who.guest, store: who.store || dbStore,
    // a machine with `boot_pass` asks for a password before it boots (powerOn)
    lock: t.boot_pass != null ? String(t.boot_pass) : null,
    handle: null, posts: [], inbox: [], prompt: null, disk: null, mem: null, run: null,
    drive: nodes.get(t.drive) || { files: [] },
    line: t.line !== false,
    mode: 'desktop', buf: [], unlocked: false, awaiting: null, tries: 0,
    node: null, menu: null,
  };
}

// The desktop the Claude window was covering. The panel draws it; the text rung reads the list.
const ICONS = [
  { id: 'claude', label: 'Claude' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'feeds', label: 'Feeds' },
  { id: 'bin', label: 'Bin' },
];

export function view(s, extra = {}) {
  if (s.mode === 'closed') return { type: 'net_screen', mode: 'closed', closed: true, page: s.page, furn: s.furnId, ...extra };
  if (s.mode === 'desktop') {
    return {
      type: 'net_screen', mode: 'desktop', title: s.name, page: s.page, furn: s.furnId, icons: ICONS, ...extra,
      lines: ['The desktop. Icons: ' + ICONS.map(i => i.label).join(', ') + '.', 'Type net open terminal, or net off to leave the computer.'],
    };
  }
  return {
    type: 'net_screen', mode: s.mode, title: s.mode === 'node' ? s.node.name : 'TERMINAL', page: s.page, furn: s.furnId,
    lines: s.buf.slice(), input: s.mode === 'lock' || s.awaiting === 'password' || s.prompt?.secret ? 'password' : s.mode === 'shell' || s.prompt ? 'text' : 'key',
    ...(s.mode === 'node' || s.dialled ? { link: s.link } : {}),
    ...(s.mode === 'node' && s.cam ? { cam: s.cam } : {}),
    ...(s.run?.prog.live ? { live: { id: s.run.id, seed: s.run.seed, best: s.best?.[s.run.id] || 0 } } : {}), ...extra,
  };
}

// ── The shell ────────────────────────────────────────────────────────────────
// Commodore rules: LOAD puts a file in memory, SAVE writes memory to the disk in drive 8, RUN runs
// what's in memory. The machine's own drive is read only; a floppy (INSERT, EJECT) is where you
// keep what you take. A device of 8 means the floppy: DIR 8, LOAD "NAME",8.
const SHELL = ['help', 'dir', 'list', 'load', 'run', 'save', 'dial', 'login', 'clear', 'exit', 'insert', 'eject', 'scratch', 'label', 'new'];
const ALIAS = { ls: 'dir', cat: 'list', read: 'list', type: 'list', cls: 'clear', clr: 'clear', quit: 'exit', bye: 'exit', atdt: 'dial', del: 'scratch', rm: 'scratch' };

export function shellVerb(word) {
  const w = String(word || '').toLowerCase();
  if (!w) return null;
  if (ALIAS[w]) return ALIAS[w];
  if (SHELL.includes(w)) return w;
  const hits = SHELL.filter(c => c.startsWith(w));
  return hits.length === 1 ? hits[0] : null;
}

const err = (s, what) => { push(s.buf, `?${what}  ERROR`); push(s.buf, 'READY.'); };
const ready = s => push(s.buf, 'READY.');

// "NAME",8 or NAME,8 or NAME 8: the name, and whether it's the floppy
export function parseArg(arg) {
  const a = String(arg || '').trim();
  const dev8 = /(^|[,\s])8\s*$/.test(a) || /^disk$/i.test(a);
  const name = a.replace(/(^|[,\s])8\s*$/, '').replace(/^disk$/i, '').replace(/"/g, '').replace(/,.*$/, '').trim().toUpperCase().slice(0, 16);
  return { name, dev8 };
}

export const DISK_FILES = 16;
const TEXT_MAX = 2000;
const blocks = f => Math.max(1, Math.ceil(((f.text || '').length + (f.program ? 600 : 0)) / 254));
const kind = f => (f.program ? 'PRG' : 'SEQ');
// what a file becomes when it's copied: its words or its program, never the lock it had
const copyOf = f => (f.program ? { name: f.name.toUpperCase(), program: f.program } : { name: f.name.toUpperCase(), text: String(f.text || '').slice(0, TEXT_MAX) });

function banner(s) {
  push(s.buf, '    **** COLDWATER BASIC V2 ****');
  push(s.buf, ' 64K RAM SYSTEM  38911 BASIC BYTES FREE');
  push(s.buf, '');
}

function bootShell(s, note = null) {
  s.mode = 'shell'; s.buf = []; s.awaiting = null;
  banner(s);
  if (note) push(s.buf, note);
  push(s.buf, 'TYPE HELP FOR COMMANDS.');
  ready(s);
}

// ── The boot lock ────────────────────────────────────────────────────────────
// A terminal with `boot_pass` asks for a password before it boots. Each player keeps their own for
// each machine (the flag `net_pass:<furniture id>`, a scrypt hash), so nobody locks anybody else out.
// The first time, it's the factory one, `boot_pass` itself (1234 on Cyd's), and getting it right
// asks for a new one, twice.
const PASS_MIN = 4, PASS_MAX = 16;
const OFF = '__off';      // Escape at the lock, which no password can be

async function powerOn(s) {
  if (!s.lock) return bootShell(s);
  s.passHash = await s.store.machinePass(s.player || { id: s.playerId }, s.furnId);
  s.mode = 'lock'; s.buf = []; s.awaiting = 'boot'; s.newPass = null;
  banner(s);
  if (!s.passHash) push(s.buf, `FIRST START. FACTORY PASSWORD: ${s.lock}`);
  push(s.buf, 'PASSWORD?');
}

async function unlock(s, line) {
  if (line.trim() === OFF) { s.mode = 'closed'; s.buf = []; return; }
  const said = line.trim();
  if (!said) return;
  push(s.buf, '*'.repeat(Math.min(PASS_MAX, said.length)));
  if (s.awaiting === 'boot') {
    const ok = s.passHash ? await checkPass(said, s.passHash) : said === s.lock;
    if (!ok) { push(s.buf, '?ACCESS DENIED  ERROR'); push(s.buf, 'PASSWORD?'); return; }
    if (s.passHash) return bootShell(s);
    s.awaiting = 'set';
    push(s.buf, 'FACTORY PASSWORD. SET YOUR OWN.');
    push(s.buf, `NEW PASSWORD? (${PASS_MIN} TO ${PASS_MAX})`);
    return;
  }
  if (s.awaiting === 'set') {
    if (said.length < PASS_MIN || said.length > PASS_MAX || said.startsWith('__')) { push(s.buf, `?${PASS_MIN} TO ${PASS_MAX} CHARACTERS  ERROR`); push(s.buf, 'NEW PASSWORD?'); return; }
    if (said === s.lock) { push(s.buf, "?THAT'S THE FACTORY ONE  ERROR"); push(s.buf, 'NEW PASSWORD?'); return; }
    s.newPass = said; s.awaiting = 'again';
    push(s.buf, 'AGAIN?');
    return;
  }
  if (s.awaiting === 'again') {
    if (said !== s.newPass) { s.newPass = null; s.awaiting = 'set'; push(s.buf, "?DIDN'T MATCH  ERROR"); push(s.buf, 'NEW PASSWORD?'); return; }
    s.passHash = await hashPass(said);
    s.newPass = null;
    await s.store.setMachinePass(s.player || { id: s.playerId }, s.furnId, s.passHash);
    return bootShell(s, 'PASSWORD SET.');
  }
}

function listing(s, title, files, free) {
  push(s.buf, `0 "${String(title).toUpperCase().slice(0, 16).padEnd(16)}"`);
  for (const f of files) push(s.buf, (`${String(blocks(f)).padEnd(4)} "${f.name.toUpperCase()}"` + (f.locked && !s.unlocked ? ' *LOCKED' : '')).padEnd(32) + kind(f));
  push(s.buf, `${Math.max(0, free - files.reduce((n, f) => n + blocks(f), 0))} BLOCKS FREE.`);
}

function show(s, f) {
  push(s.buf, '');
  const text = f.program ? (PROGRAMS[f.program]?.listing || ['10 REM']).join('\n') : (f.text || '');
  for (const l of wrap(text, COLS)) s.buf.push(f.program ? l : l.toUpperCase());
  while (s.buf.length > 24) s.buf.shift();
}

// The floppy, written back through the store. A disk you've dropped or given away isn't in the drive.
async function writeDisk(s) {
  const id = await s.store.writeDisk(s.playerId, s.disk.rowId, { label: s.disk.label, files: s.disk.files });
  if (!id) { s.disk = null; return false; }
  s.disk.rowId = id;
  return true;
}

async function shell(s, line) {
  const [w, ...rest] = line.trim().split(/\s+/);
  const arg = rest.join(' ');
  if (!w) return;
  push(s.buf, line);
  const v = shellVerb(w);
  if (!v) return err(s, 'SYNTAX');
  const files = s.drive.files || [];
  const { name, dev8 } = parseArg(arg);
  const from = dev8 ? s.disk?.files : files;
  switch (v) {
    case 'help':
      push(s.buf, 'DIR [8]  LIST [FILE[,8]]  LOAD FILE[,8]');
      push(s.buf, 'RUN  SAVE [FILE]  NEW  DIAL NUMBER');
      push(s.buf, 'INSERT  EJECT  SCRATCH FILE  LABEL NAME');
      push(s.buf, 'LOGIN  CLEAR  EXIT');
      return ready(s);
    case 'dir':
      if (dev8) {
        if (!s.disk) return err(s, 'DRIVE NOT READY');
        listing(s, s.disk.label || (s.disk.files.length ? 'UNLABELLED' : 'BLANK'), s.disk.files, 664);
      } else listing(s, s.drive.label || 'DRIVE', files, 664);
      return ready(s);
    case 'list': {
      if (!name) {
        if (!s.mem) return ready(s);
        show(s, s.mem); return ready(s);
      }
      if (dev8 && !s.disk) return err(s, 'DRIVE NOT READY');
      const f = from.find(x => x.name.toUpperCase() === name);
      if (!f) return err(s, 'FILE NOT FOUND');
      if (f.locked && !s.unlocked) return err(s, 'ACCESS DENIED');
      show(s, f); return ready(s);
    }
    case 'load': {
      if (!name) return err(s, 'MISSING FILE NAME');
      if (dev8 && !s.disk) return err(s, 'DRIVE NOT READY');
      push(s.buf, 'SEARCHING FOR ' + name);
      const f = from.find(x => x.name.toUpperCase() === name);
      if (!f) return err(s, 'FILE NOT FOUND');
      if (f.locked && !s.unlocked) return err(s, 'ACCESS DENIED');
      push(s.buf, 'LOADING');
      s.mem = copyOf(f);
      return ready(s);
    }
    case 'new': s.mem = null; return ready(s);
    case 'run': {
      const prog = s.mem?.program && PROGRAMS[s.mem.program];
      if (!s.mem) return err(s, 'NO PROGRAM');
      if (!prog) return err(s, 'NOT A PROGRAM');
      const started = prog.start(s.seed ?? Math.floor(Math.random() * 2 ** 31));
      s.run = { prog, state: started.state, id: s.mem.program, seed: started.state.seed ?? Math.floor(Math.random() * 2 ** 31) };
      for (const l of started.lines) push(s.buf, l);
      return;
    }
    case 'save': {
      if (!s.mem) return err(s, 'NOTHING IN MEMORY');
      if (!s.disk) return err(s, 'DRIVE NOT READY');
      const n = name || s.mem.name;
      if (s.disk.files.some(x => x.name === n)) return err(s, 'FILE EXISTS');
      if (s.disk.files.length >= DISK_FILES) return err(s, 'DISK FULL');
      push(s.buf, 'SAVING ' + n);
      s.disk.files.push({ ...s.mem, name: n });
      if (!(await writeDisk(s))) return err(s, 'DRIVE NOT READY');
      return ready(s);
    }
    case 'scratch': {
      if (!s.disk) return err(s, 'DRIVE NOT READY');
      const i = s.disk.files.findIndex(x => x.name === name);
      if (i < 0) return err(s, 'FILE NOT FOUND');
      s.disk.files.splice(i, 1);
      if (!(await writeDisk(s))) return err(s, 'DRIVE NOT READY');
      push(s.buf, '01, FILES SCRATCHED,01,00');
      return ready(s);
    }
    case 'label': {
      if (!s.disk) return err(s, 'DRIVE NOT READY');
      const label = String(arg).replace(/"/g, '').replace(/[^\x20-\x7E]/g, '').trim().toUpperCase().slice(0, 16);
      if (!label) return err(s, 'MISSING NAME');
      s.disk.label = label;
      if (!(await writeDisk(s))) return err(s, 'DRIVE NOT READY');
      return ready(s);
    }
    case 'insert': {
      const rows = s.playerId ? await s.store.floppies(s.playerId) : [];
      if (!rows.length) { push(s.buf, "YOU HAVEN'T GOT A DISK."); return ready(s); }
      const want = String(arg).replace(/"/g, '').trim().toUpperCase();
      const label = r => (r.disk?.label || (r.disk ? 'UNLABELLED' : 'BLANK')).toUpperCase();
      const pick = want ? rows.find(r => label(r).startsWith(want)) : rows[0];
      if (!pick) { push(s.buf, 'NO DISK LABELLED ' + want + '.'); push(s.buf, 'YOURS: ' + [...new Set(rows.map(label))].join(', ')); return ready(s); }
      s.disk = { rowId: pick.id, label: pick.disk?.label || '', files: (pick.disk?.files || []).map(f => ({ ...f })) };
      push(s.buf, `DISK IN DRIVE 8: ${label(pick)}`);
      return ready(s);
    }
    case 'eject':
      if (!s.disk) return err(s, 'DRIVE NOT READY');
      s.disk = null; push(s.buf, 'DISK OUT.');
      return ready(s);
    case 'clear': s.buf = []; return ready(s);
    // a computer used from the room boots straight to the console, so EXIT powers it off (the desktop is parked)
    case 'exit': s.mode = s.direct ? 'closed' : 'desktop'; s.buf = []; return;
    case 'login':
      if (!s.drive.password) { push(s.buf, 'NO PASSWORD SET.'); return ready(s); }
      if (s.unlocked) { push(s.buf, 'ALREADY LOGGED IN.'); return ready(s); }
      s.awaiting = 'password';
      if (s.drive.hint) push(s.buf, 'HINT: ' + s.drive.hint);
      push(s.buf, 'PASSWORD?');
      return;
    case 'dial': return dial(s, arg);
  }
}

// A running program takes every line until it ends, or until RUN/STOP (typed STOP, or Escape).
function program(s, line) {
  if (!/^__end\b/.test(line)) push(s.buf, line);
  if (/^(stop|break|exit)$/i.test(line.trim())) { s.run = null; push(s.buf, 'BREAK'); return ready(s); }
  const out = s.run.prog.input(s.run.state, line);
  for (const l of out.lines || []) push(s.buf, l);
  // a live program's best score stays on the machine until you get up
  if (out.score != null) {
    s.best ??= {};
    const was = s.best[s.run.id] || 0;
    if (out.score > was) { s.best[s.run.id] = out.score; if (was) push(s.buf, 'A NEW BEST.'); }
    else push(s.buf, `BEST SO FAR: ${was}.`);
  }
  if (out.done) { s.run = null; ready(s); }
}

function password(s, line) {
  s.awaiting = null;
  push(s.buf, '*'.repeat(Math.min(16, line.length)));
  if (line.trim().toLowerCase() === String(s.drive.password).toLowerCase()) {
    s.unlocked = true; s.tries = 0;
    push(s.buf, 'WELCOME BACK.');
    return ready(s);
  }
  s.tries++;
  return err(s, 'ACCESS DENIED');
}

// ── Dialling and the board ───────────────────────────────────────────────────
async function dial(s, number) {
  const d = digits(number);
  if (!d) return err(s, 'MISSING NUMBER');
  if (!s.line) { push(s.buf, 'NO DIAL TONE'); return ready(s); }
  push(s.buf, 'ATDT' + d);
  const node = byNumber.get(d);
  if (!node) { push(s.buf, 'NO CARRIER'); return ready(s); }
  s.link = { baud: node.baud || 2400, number: d, busy: false };
  s.dialled = true;
  // A board has as many lines as its sysop paid for, one by default. Somebody on it is a busy signal.
  if (linesInUse(node.id, s) >= (node.lines || 1)) { s.link.busy = true; push(s.buf, 'BUSY'); return ready(s); }
  s.mode = 'node'; s.node = node; s.prompt = null; s.note = null; s.tries = 0;
  s.handle = null; s.inbox = [];
  s.posts = await s.store.postsFor(node.id);
  s.menu = { at: 'logon' };
  ask(s, 'logon', 'HANDLE (NEW OR GUEST)?');
}

export function linesInUse(nodeId, self) {
  let n = 0;
  for (const x of sessions.values()) if (x !== self && x.mode === 'node' && x.node?.id === nodeId) n++;
  return n;
}

// Passwords on the net: scrypt with a salt of their own, never kept in the clear.
const scryptAsync = promisify(scrypt);
export async function hashPass(pass) {
  const salt = randomBytes(12).toString('hex');
  return `s1$${salt}$${(await scryptAsync(String(pass), salt, 32)).toString('hex')}`;
}
export async function checkPass(pass, stored) {
  const [v, salt, hex] = String(stored || '').split('$');
  if (v !== 's1' || !salt || !hex) return false;
  const got = await scryptAsync(String(pass), salt, 32), want = Buffer.from(hex, 'hex');
  return want.length === got.length && timingSafeEqual(got, want);
}

async function logOn(s, shown) {
  s.handle = shown;
  s.inbox = await s.store.inbox(s.node.id, s.playerId);
  s.menu.at = 'main';
  const unread = s.inbox.filter(x => !x.is_read).length;
  s.note = `WELCOME, ${shown}. ${unread ? `${unread} NEW MAIL.` : 'NO NEW MAIL.'}`;
  paintNode(s);
}

export function hangup(s, quiet = false, why = null) {
  const bye = why || s.node?.goodbye;
  s.mode = 'shell'; s.node = null; s.menu = null; s.prompt = null; s.buf = [];
  if (!quiet) { if (bye) { push(s.buf, bye); push(s.buf, ''); } push(s.buf, 'NO CARRIER'); }
  ready(s);
}

// A board's posts: the sysop's authored ones, then players' in the order they came.
export function postsOn(s, i) {
  const b = s.node.boards[i];
  return [...(b.posts || []), ...s.posts.filter(p => p.board === b.name)];
}

const LIMITS = { handle: 12, subject: 24, body: 240 };
export const cleanText = (t, max) => String(t ?? '').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
export const goodHandle = h => /^[A-Za-z0-9_-]{3,12}$/.test(h);
const POST_GAP_MS = 30 * 1000;
const lastPost = new Map();       // playerId -> ms

function paintNode(s) {
  const n = s.node, m = s.menu;
  s.buf = []; s.cam = null;
  const head = ` ${n.name.toUpperCase()} `;
  push(s.buf, head.padStart(Math.floor((COLS + head.length) / 2), '=').padEnd(COLS, '='));
  if (m.at === 'logon') {
    for (const l of n.welcome || []) push(s.buf, l);
    push(s.buf, 'SYSOP: ' + (n.sysop || 'UNKNOWN'));
    push(s.buf, rule());
  } else if (m.at === 'main') {
    push(s.buf, s.handle ? `ON AS ${s.handle}.` : 'ON AS A GUEST. READ ONLY.');
    push(s.buf, rule());
    push(s.buf, `[1] BOARDS  [2] FILES  [3] MAIL${s.handle ? '' : '  [L] LOG ON'}`);
    if (camerasOf(n)) push(s.buf, '[4] CAMERAS');
    push(s.buf, '[G] GOODBYE');
  } else if (m.at === 'cams') {
    paintDirectory(s.buf, camerasOf(n), m.camPage || 0);
  } else if (m.at === 'cam') {
    s.cam = paintFeed(s.buf, camerasOf(n)[m.cam], Date.now(), m.enh || 0);
  } else if (m.at === 'boards') {
    (n.boards || []).forEach((b, i) => push(s.buf, `[${i + 1}] ${b.name}  (${postsOn(s, i).length})`));
    push(s.buf, rule());
    push(s.buf, '[#] READ A BOARD  [Q] BACK');
  } else if (m.at === 'board') {
    const b = n.boards[m.board], ps = postsOn(s, m.board);
    push(s.buf, b.name);
    // the last nine, numbered from one, so a key still picks a post
    m.offset = Math.max(0, ps.length - 9);
    ps.slice(m.offset).forEach((p, i) => push(s.buf, `[${i + 1}] ${p.subject} / ${p.handle || p.from}`));
    if (!ps.length) push(s.buf, 'NO POSTS YET.');
    push(s.buf, rule());
    push(s.buf, '[#] READ  [P] POST  [Q] BACK');
  } else if (m.at === 'post') {
    const p = postsOn(s, m.board)[m.post];
    push(s.buf, 'FROM: ' + (p.handle || p.from));
    push(s.buf, 'SUBJ: ' + p.subject);
    push(s.buf, rule());
    for (const l of wrap(p.body || '', COLS)) s.buf.push(l.toUpperCase());
    while (s.buf.length > 22) s.buf.splice(4, 1);
    push(s.buf, rule());
    push(s.buf, '[N] NEXT  [Q] BACK');
  } else if (m.at === 'files') {
    (n.files || []).forEach((f, i) => push(s.buf, `[${i + 1}] ${f.name}`));
    if (!(n.files || []).length) push(s.buf, 'NOTHING HERE YET.');
    push(s.buf, rule());
    push(s.buf, '[#] READ A FILE  [Q] BACK');
  } else if (m.at === 'file') {
    const f = n.files[m.file];
    push(s.buf, f.name);
    push(s.buf, rule());
    if (f.program) push(s.buf, 'A PROGRAM. DOWNLOAD IT TO DISK, THEN LOAD AND RUN IT.');
    else for (const l of wrap(f.text || '', COLS)) s.buf.push(l.toUpperCase());
    while (s.buf.length > 23) s.buf.splice(3, 1);
    push(s.buf, '[D] DOWNLOAD  [Q] BACK');
  } else if (m.at === 'mail') {
    push(s.buf, `MAIL FOR ${s.handle}`);
    s.inbox.slice(0, 9).forEach((x, i) => push(s.buf, `[${i + 1}]${x.is_read ? ' ' : '*'}${x.subject} / ${x.from_handle}`));
    if (!s.inbox.length) push(s.buf, 'NO MAIL.');
    push(s.buf, rule());
    push(s.buf, '[#] READ  [W] WRITE  [Q] BACK');
  } else if (m.at === 'letter') {
    const x = s.inbox[m.letter];
    push(s.buf, 'FROM: ' + x.from_handle);
    push(s.buf, 'SUBJ: ' + x.subject);
    push(s.buf, rule());
    for (const l of wrap(x.body || '', COLS)) s.buf.push(l.toUpperCase());
    while (s.buf.length > 22) s.buf.splice(4, 1);
    push(s.buf, rule());
    push(s.buf, '[R] REPLY  [Q] BACK');
  }
  if (s.note) { push(s.buf, s.note); s.note = null; }
  if (s.prompt) push(s.buf, s.prompt.ask);
}

// A question on the board, answered by a typed line. An empty answer cancels.
function ask(s, kind, ask, data = {}) { s.prompt = { kind, ask, ...data }; paintNode(s); }

const LOGON_ASK = 'HANDLE (NEW OR GUEST)?';
const LOGON = new Set(['logon', 'password', 'newhandle', 'newpass', 'newpass2']);

async function answer(s, line) {
  const p = s.prompt;
  s.prompt = null;
  const said = line.trim();
  if (!said) {
    // at the logon a blank line is asked again, as a board would; anywhere else it cancels
    if (LOGON.has(p.kind)) { if (s.menu.at !== 'logon') { s.note = 'CANCELLED.'; return paintNode(s); } return ask(s, 'logon', LOGON_ASK); }
    s.note = 'CANCELLED.'; return paintNode(s);
  }
  if (p.kind === 'logon') {
    const w = said.toLowerCase();
    if (w === 'g' || w === 'bye' || w === 'goodbye') return hangup(s);
    if (w === 'guest') { s.menu.at = 'main'; s.note = 'GUEST ACCESS.'; return paintNode(s); }
    if (w === 'new') {
      if (s.guest || !s.playerId) { s.note = 'GUESTS CAN READ. REGISTER TO POST.'; return ask(s, 'logon', LOGON_ASK); }
      const mine = await s.store.handleOf(s.playerId);
      if (mine) { s.note = `YOU'RE ${mine} ON THE NET.`; return ask(s, 'logon', LOGON_ASK); }
      return ask(s, 'newhandle', 'NEW HANDLE?');
    }
    const rec = await s.store.findHandle(said);
    if (!rec) { s.note = 'NO SUCH USER. TYPE NEW TO JOIN.'; return ask(s, 'logon', LOGON_ASK); }
    return ask(s, 'password', 'PASSWORD?', { rec, secret: true });
  }
  if (p.kind === 'password') {
    // somebody else's handle never logs on, whatever's typed, and the board doesn't say why
    const ok = p.rec.player_id === s.playerId && await checkPass(said, p.rec.pass_hash);
    if (ok) return logOn(s, p.rec.shown);
    if (++s.tries >= 3) return hangup(s, false, 'TOO MANY TRIES.');
    s.note = 'WRONG PASSWORD.';
    return ask(s, 'password', 'PASSWORD?', { rec: p.rec, secret: true });
  }
  if (p.kind === 'newhandle') {
    if (!goodHandle(said)) { s.note = '3 TO 12 LETTERS, NUMBERS, - OR _.'; return ask(s, 'newhandle', 'NEW HANDLE?'); }
    if (await s.store.findHandle(said)) { s.note = 'TAKEN. TRY ANOTHER.'; return ask(s, 'newhandle', 'NEW HANDLE?'); }
    return ask(s, 'newpass', 'PICK A PASSWORD?', { shown: said, secret: true });
  }
  if (p.kind === 'newpass') {
    if (said.length < 4 || said.length > 16) { s.note = '4 TO 16 CHARACTERS.'; return ask(s, 'newpass', 'PICK A PASSWORD?', { shown: p.shown, secret: true }); }
    return ask(s, 'newpass2', 'AGAIN?', { shown: p.shown, pass: said, secret: true });
  }
  if (p.kind === 'newpass2') {
    if (said !== p.pass) { s.note = "DIDN'T MATCH."; return ask(s, 'newpass', 'PICK A PASSWORD?', { shown: p.shown, secret: true }); }
    if (!(await s.store.claimHandle(s.playerId, p.shown, await hashPass(said)))) { s.note = 'TAKEN. TRY ANOTHER.'; return ask(s, 'newhandle', 'NEW HANDLE?'); }
    return logOn(s, p.shown);
  }
  if (p.kind === 'subject') return ask(s, 'body', 'MESSAGE? (ONE LINE)', { subject: cleanText(line, LIMITS.subject), to: p.to });
  if (p.kind === 'to') return ask(s, 'subject', 'SUBJECT?', { to: line.trim() });
  if (p.kind === 'body') {
    const body = cleanText(line, LIMITS.body);
    if (p.to) {
      const ok = await s.store.sendMail(s.node.id, s.handle, p.to, p.subject, body);
      s.note = ok ? 'SENT.' : `NOBODY HERE CALLED ${p.to.toUpperCase()}.`;
      return paintNode(s);
    }
    const board = s.node.boards[s.menu.board];
    await s.store.addPost(s.node.id, s.playerId, { board: board.name, handle: s.handle, subject: p.subject, body });
    lastPost.set(s.playerId, Date.now());
    s.note = 'POSTED.';
    return paintNode(s);
  }
  paintNode(s);
}

// Posting and mail want a handle, and a guest can't have one: a guest's words don't stay.
function canWrite(s) {
  if (s.guest) { s.note = 'GUESTS CAN READ. REGISTER TO POST.'; paintNode(s); return false; }
  if (!s.handle) { s.note = 'LOG ON TO DO THAT. PRESS L.'; s.menu.at = 'main'; paintNode(s); return false; }
  return true;
}

// XMODEM to the floppy in drive 8, which was put in at the shell before dialling.
async function download(s, f) {
  if (!s.disk) return 'NO DISK IN DRIVE 8. INSERT ONE FIRST.';
  const name = f.name.toUpperCase().slice(0, 16);
  if (s.disk.files.some(x => x.name === name)) return 'ALREADY ON YOUR DISK.';
  if (s.disk.files.length >= DISK_FILES) return 'DISK FULL.';
  s.disk.files.push({ ...copyOf(f), name });
  if (!(await writeDisk(s))) return 'DRIVE NOT READY.';
  return `XMODEM: ${blocks(f)} BLOCKS. OK.`;
}

async function board(s, line) {
  if (s.prompt) return answer(s, line);
  const k = line.trim().toLowerCase();
  const m = s.menu, n = s.node;
  if (k === 'g' || k === 'goodbye' || k === 'bye') return hangup(s);
  const back = { cams: 'main', cam: 'cams', logon: 'main', boards: 'main', files: 'main', mail: 'main', board: 'boards', post: 'board', file: 'files', letter: 'mail' };
  if (k === 'q' || k === 'back') { if (back[m.at]) m.at = back[m.at]; return paintNode(s); }
  const num = Number(k) - 1;
  if (m.at === 'main') {
    if (k === '1') m.at = 'boards';
    else if (k === '2') m.at = 'files';
    else if (k === '3') { if (!canWrite(s)) return; m.at = 'mail'; }
    else if (k === 'l' && !s.handle) { m.at = 'logon'; return ask(s, 'logon', LOGON_ASK); }
    else if (k === '4' && camerasOf(n)) { m.at = 'cams'; m.camPage = 0; }
  }
  else if (m.at === 'cams' && k === 'n') { const pages = Math.ceil(camerasOf(n).length / CAM_PAGE); m.camPage = ((m.camPage || 0) + 1) % pages; }
  else if (m.at === 'cams' && num >= 0 && num < CAM_PAGE && camerasOf(n)[(m.camPage || 0) * CAM_PAGE + num]) { m.at = 'cam'; m.enh = 0; m.cam = (m.camPage || 0) * CAM_PAGE + num; }
  else if (m.at === 'cam' && k === 'n') { m.cam = (m.cam + 1) % camerasOf(n).length; m.enh = 0; }
  // ENHANCE: one step sharper, up to full
  else if (m.at === 'cam' && k === 'e') m.enh = Math.min(ENHANCE_MAX, (m.enh || 0) + 1);
  else if (m.at === 'boards' && n.boards?.[num]) { m.at = 'board'; m.board = num; }
  else if (m.at === 'board' && k === 'p') {
    if (!canWrite(s)) return;
    const wait = (lastPost.get(s.playerId) || 0) + POST_GAP_MS - Date.now();
    if (wait > 0) { s.note = `LINE BUSY. TRY IN ${Math.ceil(wait / 1000)}S.`; return paintNode(s); }
    return ask(s, 'subject', 'SUBJECT?');
  }
  else if (m.at === 'board' && postsOn(s, m.board)[(m.offset || 0) + num] && num >= 0) { m.at = 'post'; m.post = (m.offset || 0) + num; }
  else if (m.at === 'post' && k === 'n') { const ps = postsOn(s, m.board); m.post = (m.post + 1) % ps.length; }
  else if (m.at === 'files' && n.files?.[num]) { m.at = 'file'; m.file = num; }
  else if (m.at === 'file' && k === 'd') s.note = await download(s, n.files[m.file]);
  else if (m.at === 'mail' && k === 'w') return ask(s, 'to', 'TO WHICH HANDLE?');
  else if (m.at === 'mail' && s.inbox[num] && num >= 0) {
    m.at = 'letter'; m.letter = num;
    const x = s.inbox[num];
    if (!x.is_read) { x.is_read = true; await s.store.markRead(x.id); }
  }
  else if (m.at === 'letter' && k === 'r') {
    const x = s.inbox[m.letter];
    return ask(s, 'body', 'MESSAGE? (ONE LINE)', { to: x.from_handle, subject: cleanText('RE: ' + x.subject, LIMITS.subject) });
  }
  paintNode(s);
}

// One step of a session for one typed line. The session holds the result.
export async function step(s, raw) {
  const line = String(raw ?? '');
  s.dialled = false;
  if (s.mode === 'desktop') {
    const w = line.trim().toLowerCase().replace(/^(open|run|click|start)\s+/, '');
    if (w === 'terminal' || w === 'term') return powerOn(s);
    if (w === 'off' || w === 'exit' || w === 'quit') { s.mode = 'closed'; return; }
    return;
  }
  if (s.mode === 'lock') return unlock(s, line);
  if (s.mode === 'shell') {
    if (s.awaiting === 'password') return password(s, line);
    if (s.run) return program(s, line);
    return shell(s, line);
  }
  if (s.mode === 'node') return board(s, line);
}

// ── Verbs ────────────────────────────────────────────────────────────────────
function current(player) {
  const s = sessions.get(player.id);
  if (s && s.zone !== player.current_zone) { sessions.delete(player.id); return null; }
  return s || null;
}

// One line at a time per session: two lines sent fast mustn't interleave their awaits.
function serial(s, fn) {
  const run = (s.queue || Promise.resolve()).then(fn, fn);
  s.queue = run.catch(() => {});
  return run;
}

function reply(player, s) {
  const v = view(s, s.dialled ? { dial: true } : {});
  if (s.mode === 'closed') sessions.delete(player.id);
  return v;
}

async function cmdUse(args, raw, player) {
  const t = pickTerminal(getZoneFurniture(player.current_zone), args.join(' '));
  if (!t) return undefined;           // not a computer: the engine's `use` and the others keep the verb
  const s = newSession(t, player.current_zone, { id: player.id, player, guest: isGuest(player) });
  sessions.set(player.id, s);
  // straight to the console: the Claude window and the desktop are parked (their code stays for later)
  s.direct = true;
  await serial(s, () => powerOn(s));
  return { ...view(s), boot: true, mainMsg: `You sit at the ${t.name} and wake the screen.` };
}

async function cmdNet(args, raw, player) {
  const s = current(player);
  if (!s) return { type: 'error', message: "You're not at a computer. Try use computer." };
  await serial(s, () => step(s, args.join(' ')));
  return reply(player, s);
}

async function cmdDial(args, raw, player) {
  const s = current(player);
  if (!s) return { type: 'error', message: 'You need a computer with a phone line to dial.' };
  if (s.mode === 'lock') return { type: 'error', message: 'The computer wants its password first.' };
  await serial(s, async () => {
    if (s.mode === 'desktop') bootShell(s);
    if (s.mode === 'node') hangup(s, true);
    if (s.mode === 'shell') await shell(s, 'DIAL ' + args.join(' '));
  });
  return reply(player, s);
}

async function cmdHangup(args, raw, player) {
  const s = current(player);
  if (!s || s.mode !== 'node') return { type: 'error', message: "You're not connected to anything." };
  hangup(s);
  return reply(player, s);
}

// Leaving the room leaves the computer: the panel closes.
on('zone.entered', ({ actor }) => {
  if (!actor?.id || !sessions.has(actor.id)) return;
  sessions.delete(actor.id);
  sendToPlayer(actor.id, { type: 'net_screen', mode: 'closed', closed: true });
});
on('player.logout', ({ id }) => { if (id) { sessions.delete(id); dbStore.forget(id); } });

export const specializedActions = [
  { verb: 'use', requiredFlag: 'terminal', handler: cmdUse },
];

export const commands = { net: cmdNet, dial: cmdDial, hangup: cmdHangup };

// In a room walked in GLASS a computer offers Use on its card, so F sits you at it
export const hooks = {
  'furniture.acts': (f) => (f?.flags?.terminal ? [{ verb: 'use', cmd: `use ${String(f.name || 'computer').toLowerCase()}` }] : undefined),
};

export const _test = { nodes, byNumber, sessions, step, view, newSession, pickTerminal, shellVerb, indexNodes, bootShell, powerOn, loadNodes, lastPost, hashPass, checkPass, linesInUse, parseArg };
