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
};

function status(st) {
  return `T ${String(st.t).padStart(3)}  H ${String(n1(st.h)).padStart(5)}  V ${String(n1(st.v)).padStart(5)}  F ${st.f}`;
}
