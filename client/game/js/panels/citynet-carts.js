// LIVE PROGRAMS on the city net's CRT (plugins/citynet/programs.js marks them `live`). They run
// here, in real time, on the screen's own 40 by 25 grid of characters, because a game of snake
// can't wait for the server on every step. Only the end goes back, as the line '__end <score>', so
// the score is the player's word and nothing may ever be paid out on it.
//
// A cart is { start(seed) -> state, key(state, key), step(state) -> done?, draw(state, grid), score(state), hz }.
// The grid is an array of 25 strings of 40 characters; the panel paints it into the glass.

export const COLS = 40, ROWS = 25;

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

const DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
const blank = () => Array.from({ length: ROWS }, () => Array(COLS).fill(' '));
function text(g, x, y, s) { for (let i = 0; i < s.length && x + i < COLS; i++) if (x + i >= 0) g[y][x + i] = s[i]; }
function box(g) {
  for (let x = 0; x < COLS; x++) { g[1][x] = '='; g[ROWS - 1][x] = '='; }
  for (let y = 1; y < ROWS; y++) { g[y][0] = '|'; g[y][COLS - 1] = '|'; }
}
const inside = (x, y) => x > 0 && x < COLS - 1 && y > 1 && y < ROWS - 1;

const CARTS = {
  // Eat the @. Every one makes you longer and a little faster.
  snake: {
    hz: 8,
    start(seed) {
      const st = { r: rng(seed), body: [[20, 13], [19, 13], [18, 13]], dir: [1, 0], next: [1, 0], food: null, score: 0, t: 0 };
      place(st); return st;
    },
    key(st, k) {
      const d = DIRS[k] || DIRS[k.toLowerCase?.()];
      if (d && (d[0] !== -st.dir[0] || d[1] !== -st.dir[1])) st.next = d;
    },
    step(st) {
      st.dir = st.next;
      const [hx, hy] = st.body[0];
      const nx = hx + st.dir[0], ny = hy + st.dir[1];
      if (!inside(nx, ny) || st.body.some(([x, y]) => x === nx && y === ny)) return true;
      st.body.unshift([nx, ny]);
      if (nx === st.food[0] && ny === st.food[1]) { st.score += 10; place(st); this.hz = Math.min(18, 8 + st.score / 50); }
      else st.body.pop();
    },
    draw(st, g) {
      box(g); text(g, 1, 0, `SNAKE  SCORE ${st.score}`);
      g[st.food[1]][st.food[0]] = '@';
      st.body.forEach(([x, y], i) => { g[y][x] = i ? 'o' : 'O'; });
    },
  },

  // You (blue, #) against the machine (red, %). Whoever hits a wall or a trail first loses.
  cycles: {
    hz: 10,
    start(seed) {
      return { r: rng(seed), you: { x: 8, y: 13, d: [1, 0] }, it: { x: 31, y: 13, d: [-1, 0] }, trail: new Set(), score: 0, rounds: 0, wins: 0 };
    },
    key(st, k) {
      const d = DIRS[k] || DIRS[k.toLowerCase?.()];
      if (d && (d[0] !== -st.you.d[0] || d[1] !== -st.you.d[1])) st.you.d = d;
    },
    step(st) {
      const free = (x, y) => inside(x, y) && !st.trail.has(x + ',' + y);
      // the machine looks one cell ahead, and turns to whichever side has more room
      const it = st.it;
      const ahead = (d, n = 6) => { let c = 0; for (let i = 1; i <= n; i++) { if (!free(it.x + d[0] * i, it.y + d[1] * i)) break; c++; } return c; };
      if (ahead(it.d, 1) === 0 || st.r() < 0.06) {
        const l = [it.d[1], -it.d[0]], rt = [-it.d[1], it.d[0]];
        const best = [it.d, l, rt].filter(d => ahead(d, 1)).sort((a, b) => ahead(b, 12) - ahead(a, 12))[0];
        if (best) it.d = best;
      }
      for (const c of [st.you, it]) { st.trail.add(c.x + ',' + c.y); c.x += c.d[0]; c.y += c.d[1]; }
      const youDead = !free(st.you.x, st.you.y) || (st.you.x === it.x && st.you.y === it.y);
      const itDead = !free(it.x, it.y) || (st.you.x === it.x && st.you.y === it.y);
      st.score += 1;
      if (youDead || itDead) {
        st.rounds++;
        if (itDead && !youDead) { st.wins++; st.score += 100; }
        if (youDead) return true;
        // a win: a fresh grid, and it gets a little quicker
        Object.assign(st, { you: { x: 8, y: 13, d: [1, 0] }, it: { x: 31, y: 13, d: [-1, 0] }, trail: new Set() });
        this.hz = Math.min(20, this.hz + 2);
      }
    },
    draw(st, g) {
      box(g); text(g, 1, 0, `CYCLES  WINS ${st.wins}  SCORE ${st.score}`);
      for (const k of st.trail) { const [x, y] = k.split(',').map(Number); g[y][x] = '.'; }
      g[st.you.y][st.you.x] = '#'; if (inside(st.it.x, st.it.y)) g[st.it.y][st.it.x] = '%';
    },
  },

  // Debris falls from the Curtain. Stay under the gaps.
  rocks: {
    hz: 10,
    start(seed) { return { r: rng(seed), x: 20, rocks: [], score: 0, t: 0 }; },
    key(st, k) {
      if (k === 'ArrowLeft' || /^a$/i.test(k)) st.x = Math.max(1, st.x - 1);
      if (k === 'ArrowRight' || /^d$/i.test(k)) st.x = Math.min(COLS - 2, st.x + 1);
    },
    step(st) {
      st.t++; st.score++;
      for (const r of st.rocks) r.y++;
      st.rocks = st.rocks.filter(r => r.y < ROWS - 1);
      const n = 1 + Math.floor(st.t / 120);
      for (let i = 0; i < n; i++) if (st.r() < 0.5) st.rocks.push({ x: 1 + Math.floor(st.r() * (COLS - 2)), y: 2 });
      if (st.rocks.some(r => r.x === st.x && r.y === ROWS - 2)) return true;
    },
    draw(st, g) {
      box(g); text(g, 1, 0, `ROCKS  SCORE ${st.score}`);
      for (const r of st.rocks) g[r.y][r.x] = '*';
      g[ROWS - 2][st.x] = 'A';
    },
  },
};

function place(st) {
  do { st.food = [1 + Math.floor(st.r() * (COLS - 2)), 2 + Math.floor(st.r() * (ROWS - 3))]; }
  while (st.body.some(([x, y]) => x === st.food[0] && y === st.food[1]));
}

// Run one. paint(lines) draws the screen; done(score) is called once, at the end or on Escape.
export function runCart(id, seed, { paint, done, best = 0 }) {
  const base = CARTS[id];
  if (!base) { done(0); return { key() {}, stop() {} }; }
  const cart = { ...base };           // hz may change during a game; the next game starts fresh
  const st = cart.start(seed);
  let timer = null, over = false, last = performance.now(), acc = 0;
  const frame = (msg) => {
    const g = blank();
    cart.draw(st, g);
    if (best) text(g, COLS - 1 - `BEST ${best}`.length, 0, `BEST ${best}`);
    if (msg) text(g, Math.floor((COLS - msg.length) / 2), 12, msg);
    paint(g.map(r => r.join('')));
  };
  const finish = () => {
    if (over) return;
    over = true; clearInterval(timer);
    frame('GAME OVER');
    setTimeout(() => done(cart.score ? cart.score(st) : st.score), 1200);
  };
  timer = setInterval(() => {
    const now = performance.now();
    acc += now - last; last = now;
    while (acc >= 1000 / cart.hz && !over) {
      acc -= 1000 / cart.hz;
      if (cart.step(st)) { finish(); return; }
    }
    frame();
  }, 16);
  frame();
  return {
    key(k) { if (k === 'Escape') finish(); else if (!over) cart.key(st, k); },
    stop() { over = true; clearInterval(timer); },
  };
}

export const CART_IDS = Object.keys(CARTS);
