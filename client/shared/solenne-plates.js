// THE SOLENNE ON STACKED PLATES (docs/proposals/solenne-plates.md): the one table the GLASS arm (`solenne` in
// glass/models/downtown.js) and the room fit (scripts/content/solenne-plates-fit.mjs) both read.
//
// Metres, in the tower tile's own frame: x east, n north, the tile's middle at 0. A storey is the lift's 3.6 m, and
// lift floor `n` stands at (n - 1) * 3.6 m, so floor 1 is the street.
//
// Each storey is two things. The GLASS BOX is the same on every floor, never turned or shifted, and every room is
// fitted inside it. The SLAB (the floor's edge and its rail) is what moves: each band of four storeys turns it a few
// degrees and shifts it a little, white or dark in turn, after One Richmond Row in London, Ontario.

export const STOREY = 3.6;
export const floorM = (n) => (n - 1) * STOREY;

export const PODIUM = { floors: 3, half: 7.6 };          // floors 1 to 3: the lobby, the gym and Bishop's Blend
export const FIRST_PLATE = 4, LAST_PLATE = 31;          // the storeys on plates
export const CROWN_FLOOR = 32;                           // the crown storey, under the roof deck: the sky garage, no rooms
export const BOX = { x0: -6.5, x1: 6.5, n0: -5.43, n1: 8.57 };
export const BOX_MID = [(BOX.x0 + BOX.x1) / 2, (BOX.n0 + BOX.n1) / 2];
export const SLAB = { half: 7.8, t: 0.32, rail: 1.05 };
// the crown storey is a plate like the rest; the roof deck is over it, square, and the lift opens on it
export const CROWN = BOX;
export const ROOF_M = (32 - 1) * 3.6 + 2.91;
// THE ROOF (docs/proposals/solenne-roof.md): one deck, at the pad's own level, that you walk right round. The lift comes
// up in the middle of it in its own small house and opens north onto the pad and the lounge; the terrace over Marrow
// Street is on the south, and a walk down each side of the house joins the two.
//   DECK   the floor inside the parapet, whose 0.14 m wall runs out to the slab's edge
//   HOUSE  the lift's house, walls and all, `h` high, with its porch reaching north over the doors
//   PAD    the middle of the touchdown circle, and its radius
// The rooms, their furniture and the airfield's `flags.pad_at` are written from these by scripts/content/solenne-roof.mjs.
export const DECK = { x0: -7.66, x1: 7.66, n0: -6.09, n1: 9.23, upstand: 0.42, rail: 1.1 };
export const HOUSE = { x0: -1.38, x1: 1.38, n0: -1.89, n1: 0.87, h: 3, porch: 1.3 };
export const PAD = [3.65, 5.4], PAD_R = 3.1;
// the pieces big enough to see from the air, each its middle [x, n] and its size along x and n, metres: the model draws
// them as plain masses and the rooms put the real ones in the same places
export const ROOF_PIECES = {
  pool: { at: [-3.9, -5.05], w: 6, d: 1.8, h: 0.5 },
  awning: { at: [4.9, -4.5], w: 4.6, d: 3, h: 2.6 },
  bar: { at: [0, -2.35], w: 2.4, d: 0.7, h: 1.1 },
  sofa: { at: [-4.6, 5.35], w: 2.2, d: 0.95, h: 0.75 },
  fire: { at: [-4.6, 7.55], w: 2.4, d: 0.6, h: 0.45 },
};

// one row a band of four storeys, from floor 4 up: its turn in degrees (clockwise from above), its shift [x, n] in
// metres, and whether its slab is white or dark
export const BANDS = [
  { turn: 0, shift: [0, 0], tone: 'white' },
  { turn: 4, shift: [0.1, 0.2], tone: 'dark' },
  { turn: -2, shift: [-0.1, 0.1], tone: 'white' },
  { turn: 5, shift: [0.05, 0.1], tone: 'dark' },
  { turn: -4, shift: [-0.1, 0], tone: 'white' },
  { turn: 2, shift: [0.1, 0.25], tone: 'dark' },
  { turn: -5, shift: [0, 0.15], tone: 'white' },
];
export const bandOf = (n) => BANDS[Math.max(0, Math.min(BANDS.length - 1, Math.floor((n - FIRST_PLATE) / 4)))];
// ⚠ FLOOR 30'S SLAB STOPS AT THE NORTH GLASS. It has no deck there, and its lip hung over 29's balcony as a strip in
// the air (2026-12-24). It keeps its turn, so the three street sides don't change.
const OPEN_NORTH = [30];
// the slab under floor n (the roof of floor n - 1): its middle [x, n], its turn in radians, and `cutN`, how many
// metres are off its north edge so none of that edge is past the glass
export function slabOf(n) {
  const b = bandOf(Math.min(n, LAST_PLATE)), s = { x: BOX_MID[0] + b.shift[0], n: BOX_MID[1] + b.shift[1], yaw: b.turn * Math.PI / 180, tone: b.tone, cutN: 0 };
  if (OPEN_NORTH.includes(n)) s.cutN = Math.max(0, SLAB.half - (BOX.n1 - 0.05 - s.n - SLAB.half * Math.abs(Math.sin(s.yaw))) / Math.cos(s.yaw));
  return s;
}

// A slab must hold the glass box with a lip all round and stay inside the tile on the street sides (east, west and
// south: The Flute, Marrow House and Marrow Street); it may hang over Solenne Gardens to the north. Returns a list of
// problems, empty when every band is good. The fit script and the shapes gate call it.
export const SIDE_ROOM = 8.7;
export function plateProblems() {
  const out = [];
  BANDS.forEach((b, i) => {
    const t = b.turn * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), cx = BOX_MID[0] + b.shift[0], cn = BOX_MID[1] + b.shift[1];
    for (const [x, n] of [[BOX.x0, BOX.n0], [BOX.x1, BOX.n0], [BOX.x1, BOX.n1], [BOX.x0, BOX.n1]]) {
      const dx = x - cx, dn = n - cn, u = dx * c - dn * s, v = dx * s + dn * c;
      if (Math.abs(u) > SLAB.half - 0.1 || Math.abs(v) > SLAB.half - 0.1) out.push(`band ${i}: the glass box's corner ${x},${n} is past its slab`);
    }
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = cx + (u * c + v * s) * SLAB.half, n = cn + (-u * s + v * c) * SLAB.half;
      if (Math.abs(x) > SIDE_ROOM) out.push(`band ${i}: the slab reaches ${x.toFixed(2)} m east or west`);
      if (n < -SIDE_ROOM) out.push(`band ${i}: the slab reaches ${(-n).toFixed(2)} m south`);
    }
  });
  for (const b of BALCONIES) {
    if (Math.max(-b.x0, b.x1) > SIDE_ROOM) out.push(`floor ${b.floor}: a balcony reaches past the tile east or west`);
    if (b.n0 < -SIDE_ROOM) out.push(`floor ${b.floor}: a balcony reaches ${(-b.n0).toFixed(2)} m south`);
  }
  return out;
}

// THE BALCONIES of the premium floors, as decks on lift floor `floor`. A room over one may say `balcony: true` and
// walk out on it (Residence 24, its upstairs and three of the Penthouse's four floors do); the rest keep `balcony: false`. 2.4 m deep, past the glass box and its 0.14 m wall. A flat's lounge
// (Residence 16 to 26 and the Penthouse) gets one south over Marrow Street; a duplex's room upstairs and the
// Penthouse's 29 and 31 get one north over the gardens. ⚠ NONE ON 30: its deck was a low grey roof over 29's
// (2026-12-24), so 29's balcony is open to the sky.
const DECK_D = 2.4, WALL = 0.14;
// the floors whose room walks out on its deck (`balcony` on the room): the room draws that deck's rail, so the model
// leaves its own off, or the two stood a hand apart as a doubled, gapped pane (2026-12-07)
const WALKED = [24, 25, 28, 29, 31];
const SOUTH = { x0: -6.4, x1: -1.58, n0: BOX.n0 - WALL - DECK_D, n1: BOX.n0 - WALL };
const NORTH = { x0: -6.4, x1: 6.4, n0: BOX.n1 + WALL, n1: BOX.n1 + WALL + DECK_D };
export const BALCONIES = [
  ...[16, 18, 20, 22, 24, 26, 28].map((floor) => ({ floor, ...SOUTH })),
  ...[21, 23, 25, 27, 29, 31].map((floor) => ({ floor, ...NORTH })),
].map((b) => (WALKED.includes(b.floor) ? { ...b, walked: true } : b));

// THE CYAN CORNER, as One Richmond Row has its red one near the top: two fins framing the glass box's south-west corner
// (the one Marrow Street sees) from floor `from` to the roof deck's underside. `w` is how far along each face the frame reaches. It stands off the glass, so it hides no window.
// ⚠ IT STOPS UNDER THE DECK. It ran 1.2 m over it, and that corner is the terrace people walk on (2026-12-28).
export const ACCENT = { from: 22, w: 5.2, t: 0.45, over: -SLAB.t, rgb: [38, 196, 226] };
