// Programs that RUN on a city net machine. A file with `program: <id>` is one of these; it's copied
// and traded like any other file, so a disk of games is warez. A program is a little state machine:
// start() returns its first lines and state, input(state, line) the next lines, and `done` ends it.
// Everything is seeded from the state, so a run can be replayed in regress.

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

const n1 = (x) => Math.round(x * 10) / 10;

export const PROGRAMS = {
  // Guess the number, the first program everybody typed in.
  guess: {
    listing: ['10 REM GUESS', '20 N=INT(RND(1)*100)+1', '30 INPUT "GUESS";G', '40 IF G<N THEN PRINT "HIGHER"'],
    start(seed) {
      const n = 1 + Math.floor(rng(seed)() * 100);
      return { state: { n, tries: 0 }, lines: ["I'M THINKING OF A NUMBER", 'FROM 1 TO 100.', 'GUESS?'] };
    },
    input(st, line) {
      const g = Math.round(Number(line));
      if (!Number.isFinite(g)) return { lines: ['?REDO FROM START', 'GUESS?'] };
      st.tries++;
      if (g < st.n) return { lines: ['HIGHER.', 'GUESS?'] };
      if (g > st.n) return { lines: ['LOWER.', 'GUESS?'] };
      return { lines: [`THAT'S IT. ${st.tries} ${st.tries === 1 ? 'GO' : 'GOES'}.`], done: true };
    },
  },

  // Land a cargo pod on a roof pad. Two seconds a turn; burn 0 to 20.
  padlander: {
    listing: ['10 REM PADLANDER BY GRIDROT', '20 H=300:V=20:F=150', '30 INPUT "BURN";B', '40 V=V+(2-B*.4)*2'],
    start() {
      const st = { h: 300, v: 20, f: 150, t: 0 };
      return { state: st, lines: ['PADLANDER. PUT THE POD ON THE PAD.', 'UNDER 5 M/S IS A LANDING.', 'BURN 0 TO 20 EACH TURN.', '', status(st), 'BURN?'] };
    },
    input(st, line) {
      let b = Math.round(Number(line));
      if (!Number.isFinite(b)) return { lines: ['?REDO FROM START', 'BURN?'] };
      b = Math.max(0, Math.min(20, b, st.f / 2));
      const dt = 2, acc = 2 - b * 0.4;
      const v1 = st.v + acc * dt;
      let h1 = st.h - (st.v + v1) / 2 * dt;
      st.f = Math.max(0, st.f - b * dt); st.t += dt;
      if (h1 <= 0) {
        // where in the turn it touched, and how fast it was going then
        const touch = st.v * st.v + 2 * acc * st.h;
        const vt = Math.sqrt(Math.max(0, touch));
        st.h = 0; st.v = vt;
        const how = vt <= 5 ? 'DOWN SOFT. THE PAD CREW CLAPS.' : vt <= 12 ? "DOWN HARD. YOU'LL BE BILLED FOR THE PAD." : 'NEW CRATER. NOBODY CLAPS.';
        return { lines: [`TOUCHDOWN AT ${n1(vt)} M/S.`, how], done: true };
      }
      if (v1 < -15) return { lines: ['YOU WENT BACK UP INTO THE TRAFFIC.', 'GAME OVER.'], done: true };
      st.h = h1; st.v = v1;
      return { lines: [status(st), st.f ? 'BURN?' : 'OUT OF FUEL. BURN?'] };
    },
  },

  // ── Live programs ──────────────────────────────────────────────────────────
  // A live program runs on the screen itself (client/game/js/panels/citynet-carts.js), in real time,
  // and only its end comes back as a line: '__end <score>'. The score is the player's word for it, so
  // nothing may ever be paid out on one. The best score is kept on the session, in RAM.
  snake: live('SNAKE', ['10 REM SNAKE BY KILOBYTE', '20 POKE 53280,0', '30 REM EAT THE @. DON\'T EAT YOURSELF.']),
  cycles: live('CYCLES', ['10 REM LIGHT CYCLES', '20 REM YOU ARE BLUE. IT IS RED.', '30 REM DON\'T HIT A WALL.']),
  rocks: live('ROCKS', ['10 REM ROCKS', '20 REM DODGE THE DEBRIS FROM THE', '30 REM CURTAIN. A,D OR ARROWS.']),

  // Rule a block of Old Coldwater for ten years, one year a turn. HAMURABI, moved to the slums.
  slumlord: {
    listing: ['10 REM SLUMLORD', '20 REM AFTER HAMURABI, 1968', '30 P=100:C=2800:R=1000'],
    start(seed) {
      const st = { seed: (seed >>> 0) || 1, yr: 1, pop: 100, cred: 2800, rooms: 110, rent: 20, left: 0, phase: 'rooms' };
      return { state: st, lines: ['SLUMLORD. YOU OWN A BLOCK IN', 'OLD COLDWATER FOR TEN YEARS.', '', ...slumYear(st, 0, 0), 'ROOMS TO BUY (+) OR SELL (-)?'] };
    },
    input(st, line) {
      const n = Math.round(Number(line));
      if (!Number.isFinite(n)) return { lines: ['?REDO FROM START'] };
      const r = rng(st.seed + st.yr * 7919);
      const price = roomPrice(st);
      if (st.phase === 'rooms') {
        if (n * price > st.cred) return { lines: [`YOU HAVE ${st.cred} CREDITS. THINK AGAIN.`, 'ROOMS TO BUY (+) OR SELL (-)?'] };
        if (-n > st.rooms) return { lines: [`YOU OWN ${st.rooms} ROOMS. THINK AGAIN.`, 'ROOMS TO BUY (+) OR SELL (-)?'] };
        st.rooms += n; st.cred -= n * price; st.phase = 'repairs';
        return { lines: ['CREDITS ON REPAIRS?'] };
      }
      if (n < 0 || n > st.cred) return { lines: [`YOU HAVE ${st.cred} CREDITS.`, 'CREDITS ON REPAIRS?'] };
      st.cred -= n;
      // people stay where it's fixed up and there's a room to sleep in
      const fixed = Math.min(st.pop, Math.floor(n / (10 + st.yr * 2)));
      const left = st.pop - fixed;
      const housed = Math.min(st.pop, st.rooms);
      const raid = r() < 0.15;
      const rent = housed * st.rent * (raid ? 0.5 : 1) * (0.8 + r() * 0.4);
      st.cred += Math.floor(rent);
      const moved = Math.min(Math.max(0, st.rooms - st.pop), Math.floor(r() * 15) + (left > 0 ? 0 : 6));
      st.pop = Math.max(0, st.pop - Math.floor(left * 0.45) + moved);
      st.yr++;
      if (left > st.pop * 0.45 + 10) return { lines: [`${left} TENANTS HAD NO HEAT.`, 'THEY BURNED YOUR CAR AND LEFT.', 'THE BANK HAS THE BLOCK NOW.'], done: true };
      if (st.yr > 10) {
        const grade = st.cred > 6000 ? 'THE BANK WANTS TO MEET YOU.' : st.cred > 2800 ? 'NOT BAD. NOT GOOD. A LANDLORD.' : 'YOU SHOULD HAVE BOUGHT A BOAT.';
        return { lines: ['TEN YEARS. YOU HAVE ' + st.cred + ' CREDITS', `AND ${st.pop} TENANTS.`, grade], done: true };
      }
      st.phase = 'rooms';
      return { lines: ['', ...slumYear(st, moved, raid), 'ROOMS TO BUY (+) OR SELL (-)?'] };
    },
  },

  // DOCTOR, after ELIZA. It turns your words round and asks about your mother.
  doctor: {
    listing: ['10 REM DOCTOR', '20 REM AFTER ELIZA, 1966', '30 REM TYPE BYE TO LEAVE'],
    start(seed) {
      return { state: { n: (seed >>> 0) % 7 }, lines: ['HELLO. I AM THE DOCTOR.', "WHAT'S THE TROUBLE?"] };
    },
    input(st, line) {
      const t = String(line).toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^(bye|goodbye|quit)\b/.test(t)) return { lines: ['THAT WILL BE FIFTY CREDITS.', 'GOODBYE.'], done: true };
      st.n++;
      for (const [re, outs] of DOCTOR) {
        const m = t.match(re);
        if (m) {
          const o = outs[st.n % outs.length];
          return { lines: [o.replace('$1', flip(m[1] || '')).toUpperCase()] };
        }
      }
      return { lines: [DOCTOR_ELSE[st.n % DOCTOR_ELSE.length]] };
    },
  },
};

function status(st) {
  return `T ${String(st.t).padStart(3)}  H ${String(n1(st.h)).padStart(5)}  V ${String(n1(st.v)).padStart(5)}  F ${st.f}`;
}

function live(name, listing) {
  return {
    live: true, listing,
    start: () => ({ state: {}, lines: [`${name} IS RUNNING.`] }),
    input(st, line) {
      const m = String(line).match(/^__end\s+(\d{1,7})/);
      if (!m) return { lines: [] };
      return { lines: [`${name}: ${Number(m[1])} POINTS.`], done: true, score: Number(m[1]) };
    },
  };
}

const roomPrice = (st) => { const r = rng(st.seed * 31 + st.yr * 2654435761); r(); r(); return 120 + Math.floor(r() * 160); };

function slumYear(st, moved, raid) {
  const out = [`YEAR ${st.yr}.`];
  if (moved) out.push(`${moved} PEOPLE MOVED IN.`);
  if (raid) out.push('SPECTER RAIDED THE BLOCK. HALF RENT.');
  out.push(`TENANTS ${st.pop}  ROOMS ${st.rooms}`, `CREDITS ${st.cred}  A ROOM COSTS ${roomPrice(st)}`);
  return out;
}

const FLIP = { i: 'you', me: 'you', my: 'your', am: 'are', you: 'I', your: 'my', 'i\'m': 'you\'re', mine: 'yours' };
const flip = (s) => s.split(' ').map(w => FLIP[w] ?? w).join(' ').trim();

const DOCTOR = [
  [/\b(?:architect|ai|machine|computer)s?\b/, ['DO MACHINES WORRY YOU?', 'I AM ONLY A PROGRAM. YOU CAN TELL ME.', 'THE ARCHITECT ISN\'T LISTENING. AT 2400 BAUD, NOBODY IS.']],
  [/\b(?:mother|mum|mom|father|dad)\b/, ['TELL ME MORE ABOUT YOUR FAMILY.', 'WHO ELSE IN YOUR FAMILY WORRIES YOU?']],
  [/\bi feel (.*)/, ['WHY DO YOU FEEL $1?', 'HOW LONG HAVE YOU FELT $1?']],
  [/\bi am (.*)/, ['WHY DO YOU SAY YOU ARE $1?', 'DID YOU COME TO ME BECAUSE YOU ARE $1?']],
  [/\bi want (.*)/, ['WHAT WOULD IT MEAN IF YOU GOT $1?', 'WHY DO YOU WANT $1?']],
  [/\bbecause\b/, ['IS THAT THE REAL REASON?', 'WHAT ELSE COULD THE REASON BE?']],
  [/\b(?:yes|yeah)\b/, ['YOU SEEM SURE.', 'I SEE.']],
  [/\b(?:no|nope)\b/, ['WHY NOT?', 'YOU SOUND CERTAIN.']],
  [/\bcat\b/, ['IS THE CAT THE PROBLEM, OR ARE YOU?', 'DOES THE CAT EAT FIRST?']],
  [/\byou (.*)/, ['WE WERE TALKING ABOUT YOU, NOT ME.', 'WHY DO YOU THINK I $1?']],
];
const DOCTOR_ELSE = ['GO ON.', 'I SEE.', 'HOW DOES THAT MAKE YOU FEEL?', 'TELL ME MORE.', 'WHY DO YOU SAY THAT?'];
