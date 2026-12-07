// citynet regression suite: the desktop, the shell, the drive's lock and dialling a board, driven
// through the plugin's own step() on a session built from the real content files. The room's
// furniture cache isn't injectable from here, so `use` itself is checked only to fall through.
import { _test } from './index.js';
import { wrap, push, COLS, ROWS } from './screen.js';
import { memoryStore } from './store.js';
import { buildCall, standardFor } from '../../client/shared/modem-sound.js';

export default async function regress({ run, check }) {
  const { step, view, newSession, pickTerminal, shellVerb, nodes, byNumber } = _test;

  // ── The screen ─────────────────────────────────────────────────────────────
  check('a long line wraps to 40 columns', wrap('word '.repeat(30)).every(l => l.length <= COLS));
  const buf = []; for (let i = 0; i < 40; i++) push(buf, 'x' + i);
  check('the screen scrolls, keeping a row for the prompt', buf.length === ROWS - 1 && buf.at(-1) === 'X39');

  // ── The content ────────────────────────────────────────────────────────────
  check("Cyd's drive is loaded", nodes.get('net_drive_cyd')?.kind === 'drive');
  check('Dead Air answers on its number', byNumber.get('5550134')?.id === 'net_board_dead_air');

  // ── Picking a computer ─────────────────────────────────────────────────────
  const pc = { id: 'furn_pc', name: 'computer desk', flags: { aliases: 'desk', terminal: { drive: 'net_drive_cyd', line: true } } };
  const chair = { id: 'furn_chair', name: 'chair', flags: {} };
  check('use computer finds the terminal', pickTerminal([chair, pc], 'computer')?.id === 'furn_pc');
  check('use desk finds it by its alias', pickTerminal([pc], 'desk')?.id === 'furn_pc');
  check('use bandage in a room with a computer falls through', pickTerminal([pc], 'bandage') === null);
  check('a room with no computer falls through', pickTerminal([chair], '') === null);

  // ── The shell's words ──────────────────────────────────────────────────────
  check('first letters do', shellVerb('he') === 'help' && shellVerb('cl') === 'clear');
  check('an ambiguous start is a syntax error', shellVerb('l') === null && shellVerb('di') === null);
  check('the modern words work too', shellVerb('ls') === 'dir' && shellVerb('cat') === 'list');

  // ── A session ──────────────────────────────────────────────────────────────
  const s = newSession(pc, 'zone_x', { id: 'p_a', store: memoryStore() });
  check('a computer wakes on its desktop', s.mode === 'desktop');
  await step(s, 'open terminal');
  check('the Terminal icon boots the shell', s.mode === 'shell' && s.buf.at(-1) === 'READY.');
  await step(s, 'frobnicate');
  check('nonsense is a syntax error', s.buf.includes('?SYNTAX  ERROR'));
  await step(s, 'dir');
  check('DIR lists the drive with its locked files marked', s.buf.some(l => l.includes('"MAIL.ECHELON" *LOCKED')));
  await step(s, 'list todo');
  check('a locked file is refused before LOGIN', s.buf.at(-2) === '?ACCESS DENIED  ERROR');
  await step(s, 'login'); await step(s, 'rover');
  check('a wrong password is refused', !s.unlocked && s.awaiting === null);
  await step(s, 'login'); await step(s, 'Scrappy');
  check('the right password opens the drive', s.unlocked);
  await step(s, 'list todo');
  check('an unlocked file reads', s.buf.some(l => l.includes('BUY CAT FOOD')));

  await step(s, 'dial 555-0199');
  check('a dead number gets no carrier', s.mode === 'shell' && s.buf.includes('NO CARRIER'));
  await step(s, 'dial 555-0134');
  check('a live number connects to the board', s.mode === 'node' && s.dialled && s.node.id === 'net_board_dead_air');
  check('the call carries the line speed for the modem', view(s).link?.baud === 2400 && view(s).link?.number === '5550134');
  check('the board asks who you are first', s.menu.at === 'logon' && s.prompt?.kind === 'logon');
  await step(s, '');
  check('a blank logon is asked again', s.prompt?.kind === 'logon');
  await step(s, 'guest');
  check('GUEST gets you in to read', s.menu.at === 'main' && !s.handle);
  await step(s, '1'); await step(s, '1'); await step(s, '1');
  check('the menus reach a post', s.menu.at === 'post' && s.buf.some(l => l.includes('FROM: LOWBAUD')));
  await step(s, 'q'); await step(s, 'q'); await step(s, 'q');
  check('Q backs out to the main menu', s.menu.at === 'main');
  await step(s, 'g');
  check("G hangs up with the board's goodbye", s.mode === 'shell' && s.buf.includes('NO CARRIER') && s.buf.some(l => l.startsWith('THANKS FOR CALLING')));
  await step(s, 'exit');
  check('EXIT goes back to the desktop', s.mode === 'desktop');
  await step(s, 'off');
  check('off leaves the computer', s.mode === 'closed');

  const nolines = newSession({ ...pc, flags: { terminal: { drive: 'net_drive_cyd', line: false } } }, 'zone_x');
  await step(nolines, 'open terminal'); await step(nolines, 'dial 555-0134');
  check('a machine with no line has no dial tone', nolines.mode === 'shell' && nolines.buf.includes('NO DIAL TONE'));

  // ── One line: a second caller gets the busy signal ─────────────────────────
  const on1 = newSession(pc, 'zone_x', { id: 'p_on1', store: memoryStore() });
  const on2 = newSession(pc, 'zone_x', { id: 'p_on2', store: memoryStore() });
  _test.sessions.set('p_on1', on1); _test.sessions.set('p_on2', on2);
  await step(on1, 'open terminal'); await step(on1, 'dial 5550134');
  await step(on2, 'open terminal'); await step(on2, 'dial 5550134');
  check('a board with one line in use is busy', on2.mode === 'shell' && on2.buf.includes('BUSY') && view(on2).link?.busy === true);
  await step(on1, 'guest'); await step(on1, 'g'); await step(on2, 'dial 5550134');
  check('once the line is free, the call goes through', on2.mode === 'node');
  _test.sessions.delete('p_on1'); _test.sessions.delete('p_on2');

  // ── Passwords ──────────────────────────────────────────────────────────────
  const hp = await _test.hashPass('hunter2');
  check('a password is stored salted and hashed', hp.startsWith('s1$') && !hp.includes('hunter2') && hp !== await _test.hashPass('hunter2'));
  check('the right password checks out', await _test.checkPass('hunter2', hp));
  check('a wrong one does not', !(await _test.checkPass('hunter3', hp)) && !(await _test.checkPass('x', null)));

  // ── Phase 2: handles, posts and mail ───────────────────────────────────────
  const store = memoryStore();
  const a = newSession(pc, 'zone_x', { id: 'p_a', store });
  const b = newSession(pc, 'zone_x', { id: 'p_b', store });
  const g = newSession(pc, 'zone_x', { id: 'p_g', guest: true, store });
  for (const x of [a, b, g]) { await step(x, 'open terminal'); await step(x, 'dial 5550134'); }
  await step(a, 'Kettle2');
  check('an unknown handle is turned away', a.buf.includes('NO SUCH USER. TYPE NEW TO JOIN.') && a.prompt?.kind === 'logon');
  await step(a, 'new'); await step(a, 'no');
  check('a handle under three letters is refused', a.prompt?.kind === 'newhandle');
  await step(a, 'Kettle2'); await step(a, 'abc');
  check('a password under four characters is refused', a.prompt?.kind === 'newpass');
  check('the password is typed blind', view(a).input === 'password');
  await step(a, 'spanner'); await step(a, 'spanners');
  check('a second password that differs is refused', a.prompt?.kind === 'newpass' && !a.handle);
  await step(a, 'spanner'); await step(a, 'spanner');
  check('a new handle logs on', a.handle === 'Kettle2' && a.menu.at === 'main');
  await step(b, 'new'); await step(b, 'kettle2');
  check('a handle differing only in case is taken', b.buf.includes('TAKEN. TRY ANOTHER.'));
  await step(b, 'Mothball2'); await step(b, 'mothpass'); await step(b, 'mothpass');
  await step(g, 'new');
  check('a guest can read but not take a handle', !g.handle && g.buf.some(l => l.includes('REGISTER')));
  await step(g, 'guest');

  await step(a, '1'); await step(a, '1'); const before = a.buf.filter(l => /^\[\d\]/.test(l)).length;
  await step(a, 'p'); await step(a, 'Hello'); await step(a, 'First post from the regress suite.');
  check('a post lands on the board', a.buf.includes('POSTED.') && a.buf.filter(l => /^\[\d\]/.test(l)).length === before + 1);
  await step(a, 'p');
  check('a second post too soon is held back', a.buf.some(l => l.startsWith('LINE BUSY')) && !a.prompt);
  _test.lastPost.delete('p_a');
  await step(a, 'p'); await step(a, '');
  check('an empty answer cancels', a.buf.includes('CANCELLED.') && !a.prompt);

  await step(b, '1'); await step(b, '1');
  check("another caller sees it", b.buf.some(l => l.includes('HELLO / KETTLE2')));
  await step(g, '1'); await step(g, '1'); await step(g, 'p');
  check('a guest cannot post', !g.prompt && g.buf.some(l => l.includes('REGISTER')));

  await step(b, 'q'); await step(b, 'q'); await step(b, '3'); await step(b, 'w');
  await step(b, 'nobody9'); await step(b, 'Hi'); await step(b, 'Anyone?');
  check('mail to a handle nobody has bounces', b.buf.some(l => l.includes('NOBODY HERE CALLED NOBODY9')));
  await step(b, 'w'); await step(b, 'KETTLE2'); await step(b, 'Spanner'); await step(b, 'Was it you?');
  check('mail to a handle is sent', b.buf.includes('SENT.'));

  // someone else's handle never logs on, and three wrong passwords and the board hangs up
  await step(b, 'g'); await step(b, 'dial 5550134'); await step(b, 'Kettle2'); await step(b, 'spanner');
  check("the right password on somebody else's handle is still wrong", b.buf.includes('WRONG PASSWORD.') && !b.handle);
  await step(b, 'x'); await step(b, 'y');
  check('three wrong passwords and the board hangs up', b.mode === 'shell' && b.buf.includes('TOO MANY TRIES.') && b.buf.includes('NO CARRIER'));

  await step(a, 'g'); await step(a, 'dial 5550134'); await step(a, 'kettle2'); await step(a, 'spanner');
  check('the recipient logs on and is told of new mail', a.handle === 'Kettle2' && a.buf.some(l => l.includes('1 NEW MAIL')));
  await step(a, '3'); await step(a, '1');
  check('the letter reads, and is marked read', a.menu.at === 'letter' && a.buf.some(l => l.includes('WAS IT YOU?')) && a.inbox[0].is_read);
  await step(a, 'r'); await step(a, 'No.');
  check('a reply goes back to the sender', a.buf.includes('SENT.'));
  await step(b, 'dial 5550134'); await step(b, 'mothball2'); await step(b, 'mothpass'); await step(b, '3');
  check('the reply arrives with RE: on it', b.buf.some(l => l.includes('RE: SPANNER / KETTLE2')));

  // ── Phase 3: floppies ──────────────────────────────────────────────────────
  {
    const { parseArg } = _test;
    check('LOAD "X",8 means the floppy', parseArg('"GUESS",8').name === 'GUESS' && parseArg('"GUESS",8').dev8 && !parseArg('GUESS').dev8);
    check('DIR 8 means the floppy', parseArg('8').dev8 && parseArg('8').name === '');
    const st = memoryStore();
    st.disks.push({ id: 'd1', p: 'p_f', quantity: 2, disk: null });
    const f = newSession(pc, 'zone_x', { id: 'p_f', store: st });
    f.seed = 7;
    await step(f, 'open terminal');
    await step(f, 'save');
    check('SAVE with nothing in memory says so', f.buf.includes('?NOTHING IN MEMORY  ERROR'));
    await step(f, 'load guess');
    check('LOAD puts a program in memory', f.mem?.program === 'guess');
    await step(f, 'save');
    check('SAVE without a disk is drive not ready', f.buf.includes('?DRIVE NOT READY  ERROR'));
    await step(f, 'insert');
    check('INSERT takes a blank disk', f.disk?.rowId === 'd1' && f.buf.some(l => l.includes('DISK IN DRIVE 8: BLANK')));
    await step(f, 'save');
    check('SAVE writes it to the disk', f.disk.files.some(x => x.name === 'GUESS'));
    check('a written blank splits off its stack', st.disks.length === 2 && st.disks[0].quantity === 1 && st.disks[1].disk.files[0].program === 'guess');
    check('the session follows the written row', f.disk.rowId === st.disks[1].id);
    await step(f, 'save');
    check('a second SAVE of the same name is refused', f.buf.includes('?FILE EXISTS  ERROR'));
    await step(f, 'label  my games');
    check('LABEL names the disk', st.disks[1].disk.label === 'MY GAMES');
    await step(f, 'load readme');
    await step(f, 'login'); await step(f, 'scrappy');
    await step(f, 'load todo');
    check('a locked file loads once logged in', f.mem?.name === 'TODO' && !f.mem.locked);
    await step(f, 'save');
    check('stolen text keeps its words, not its lock', st.disks[1].disk.files.some(x => x.name === 'TODO' && x.text && !x.locked));
    await step(f, 'new');
    await step(f, 'load "guess",8');
    await step(f, 'run');
    check('RUN starts the program', !!f.run);
    const target = f.run.state.n;
    let lo = 1, hi = 100, won = false;
    for (let i = 0; i < 10 && f.run; i++) {
      const g = Math.floor((lo + hi) / 2);
      await step(f, String(g));
      if (g < target) lo = g + 1; else if (g > target) hi = g - 1; else won = true;
    }
    check('guessing the number ends the game', won && !f.run && f.buf.at(-1) === 'READY.');
    await step(f, 'run'); await step(f, 'stop');
    check('STOP breaks out of a program', !f.run && f.buf.includes('BREAK'));
    await step(f, 'scratch guess');
    check('SCRATCH deletes from the disk', !st.disks[1].disk.files.some(x => x.name === 'GUESS'));
    await step(f, 'eject'); await step(f, 'insert my');
    check('INSERT finds a disk by its label', f.disk?.label === 'MY GAMES');
    // a download from the board
    await step(f, 'dial 555-0134'); await step(f, 'guest');
    await step(f, '2');
    const pad = nodes.get('net_board_dead_air').data?.files ?? nodes.get('net_board_dead_air').files;
    await step(f, String(pad.findIndex(x => x.name === 'PADLANDER') + 1));
    await step(f, 'd');
    check('[D] downloads a program to the floppy', st.disks[1].disk.files.some(x => x.program === 'padlander') && f.buf.some(l => l.includes('XMODEM')));
    await step(f, 'd');
    check('downloading it twice says so', f.buf.some(l => l.includes('ALREADY ON YOUR DISK')));
    await step(f, 'g');
    await step(f, 'load padlander,8'); await step(f, 'run');
    for (let i = 0; i < 40 && f.run; i++) await step(f, '20');
    for (let i = 0; i < 40 && f.run; i++) await step(f, '0');
    check('PADLANDER plays to an end', !f.run);
    const nobody = newSession(pc, 'zone_x', { id: 'p_none', store: memoryStore() });
    await step(nobody, 'open terminal'); await step(nobody, 'insert');
    check('no disk, no INSERT', nobody.buf.some(l => l.includes("HAVEN'T GOT A DISK")) && !nobody.disk);
  }

  // ── The modem's call (client/shared/modem-sound.js) ───────────────────────
  // The call is the standards' own timings, so it must never get quick, and it must hold the
  // tones it claims. Goertzel over a quarter second finds how much of one frequency is there.
  const power = (c, t0, f) => {
    const sr = c.sampleRate, x = c.samples.subarray(Math.round(t0 * sr), Math.round((t0 + 0.25) * sr));
    const k = 2 * Math.cos(2 * Math.PI * f / sr); let s1 = 0, s2 = 0;
    for (const v of x) { const y = v + k * s1 - s2; s2 = s1; s1 = y; }
    return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / x.length;
  };
  check('speeds pick their standard', standardFor(300) === 'bell103' && standardFor(2400) === 'v22bis' && standardFor(33600) === 'v34');
  const c24 = buildCall({ number: '5550134', baud: 2400 });
  const at = (c, say) => c.events.find(e => e.say === say)?.t;
  check('a 2400 call takes its time to connect', at(c24, 'CONNECT 2400') > 14 && Math.abs(c24.duration - at(c24, 'CONNECT 2400')) < 0.05);
  check('it rings before it connects', at(c24, 'RINGING') < at(c24, 'CONNECT 2400'));
  check('dial tone is 350 and 440 Hz', power(c24, 0.5, 350) > 10 * power(c24, 0.5, 1000) && power(c24, 0.5, 440) > 10 * power(c24, 0.5, 1000));
  check('the answer tone is 2100 Hz', power(c24, 11.5, 2100) > 10 * power(c24, 11.5, 1500));
  check('ringback is 440 and 480 Hz', power(c24, 5.5, 480) > 10 * power(c24, 5.5, 1000));
  const c3 = buildCall({ baud: 300 });
  check('a 300 baud answer is 2225 Hz', power(c3, 11, 2225) > 10 * power(c3, 11, 2100 - 400));
  const c34 = buildCall({ baud: 33600 });
  check('a 33600 call is the longest', at(c34, 'CONNECT 33600') > at(c24, 'CONNECT 2400'));
  check('the samples stay in range', [c3, c24, c34].every(c => c.samples.every(v => Math.abs(v) <= 1)));
  const busy = buildCall({ busy: true });
  check('a busy line ends BUSY and never connects', busy.events.at(-1).say === 'BUSY' && !busy.events.some(e => /^CONNECT/.test(e.say)));

  // ── The verbs through dispatch ─────────────────────────────────────────────
  const r = await run('net dir');
  check('net with no computer says so', /not at a computer/i.test(JSON.stringify(r)));
  const h = await run('hangup');
  check('hangup with no line says so', /not connected/i.test(JSON.stringify(h)));
}
