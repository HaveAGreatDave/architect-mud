// GLASS 2 · A STADIUM'S PIECES on the Room Stage (client/shared/room-layout.js forms): a box office window with its
// grille and slot, a card pack machine lit from inside, a league's Cup in a glass case on a plinth, the board that
// shows the last champion, a door into the seats, a turnstile, a glass balustrade, the restrooms' urinals and cubicles,
// and the concourse's: a club's banner, a concession grill served over, and a tobacco booth. The seats, a rope line,
// a dugout's bat rack, a ballpark organ, a commentary desk and a buffet are at the foot. The resurfacer in its
// bay is GLASS's own machine (panels/room-machine.js), so its piece draws nothing here. Pure: batches, no GL.
//
// ⚠ IT'S ALL DATA. Nothing here names a building or a club: a seat door letters its row's `look.label`, a case holds
// whichever Cup or award its `look.cup` names (none named, and it stands empty), and the champion board's crest and colours are painted over it on
// the client from what the server sends (panels/room-stadium.js), so a second game on THOMAS uses these as they are.
//
// The frame is the piece's (gl/room-kit.js frame): x across it, y up, z out of its front, metres.

import { MAT } from './ballpark-mesh.js';
import { legend, legendWidth } from '../../../../shared/legend-font.js';
import { FT_M } from '../../../../shared/world-scale.js';
import { HUNG_AT } from '../../../../shared/room-layout.js';
import { cupDesign } from '../../../../shared/cup-design.js';
import { drawCup } from './room-cup.js';
import { drawBronze } from './bronze-statue.js';

const { GLOSS, METAL, SATIN, MATTE } = MAT;
// the codes gl/room-renderer.js reads for a light's own face (room-mesh.js GLOW, LAMP)
const GLOW = 40, LAMP = 42;
const FT = FT_M;
const STEEL = '#8d949b', DARKSTEEL = '#3a3f45', PORCELAIN = '#f1f1ec', CHROME = '#d8dde2';

// THE CUPS with no design of their own (shared/cup-design.js has the hockey Cup's), as each sport's renderer has them
// (gl/ballpark-mesh.js cupInto), turned here as [radius, height] in feet and stood in metres. `rim` is what each band
// is in: silver, dark, gold.
const CUPS = {
  // Deadball's: a stepped base, the stem, a deep bowl flaring to its lip, a ring handle either side, all gold
  baseball: { parts: [['gold', [[0.9, 0], [0.9, 0.25], [0.62, 0.32], [0.55, 0.6], [0.22, 0.75], [0.18, 1.4], [0.3, 1.55], [0.75, 1.8], [1.05, 2.4], [1.15, 3.1], [1.1, 3.2], [0.9, 3.1]]]],
    handles: { r: 1.15, y: 2.7, ring: 0.48 }, scale: 0.9 },
};
const CUP_COL = { gold: '#d8b24a' };

// THE AWARDS, which aren't a league's and aren't turned: each draws itself with its foot at y, `tall` and `r` metres.
const AWARDS = {
  // for a television programme: a little gold set with its aerials up, on a stem and a black stone foot
  television: { tall: 0.54, r: 0.16, draw(K, F, y) {
    const { pbox, P } = F, gold = CUP_COL.gold, [u, v] = P(0, 0, 0);
    pbox(-0.12, 0.12, y, y + 0.045, -0.09, 0.09, '#17161a', 1, null, GLOSS);
    pbox(-0.1, 0.1, y + 0.045, y + 0.058, -0.072, 0.072, gold, 1.1, null, METAL);
    K.lathe(u, v, [[0.05, 0.058], [0.024, 0.08], [0.016, 0.13], [0.03, 0.15], [0.016, 0.17], [0.02, 0.2], [0.045, 0.216]].map(([r, h]) => [r, y + h]), gold, 1.12, 18, METAL);
    // the set (+x is on your left as you face it): its case, a dark screen in a raised surround, two knobs and a speaker's slots beside it
    const b = y + 0.214, t = y + 0.394, z = 0.058;
    pbox(-0.125, 0.125, b, t, -0.05, z, gold, 1.08, null, METAL);
    pbox(-0.055, 0.11, b + 0.018, t - 0.018, z, z + 0.007, gold, 1.18, null, METAL);
    pbox(-0.045, 0.1, b + 0.028, t - 0.028, z + 0.007, z + 0.009, '#14181d', 1, null, GLOSS);
    for (const h of [0.036, 0.074]) pbox(-0.102, -0.078, t - h - 0.012, t - h + 0.012, z, z + 0.014, '#17161a', 1, null, GLOSS);
    for (let i = 0; i < 4; i++) pbox(-0.11, -0.07, b + 0.026 + i * 0.014, b + 0.031 + i * 0.014, z, z + 0.002, '#17161a', 1, null, MATTE);
    // the aerials, a tip on each
    for (const sd of [-1, 1]) {
      const w = 0.0035, at = (k, dx, dz) => P(sd * (0.012 + 0.098 * k) + dx, t + 0.132 * k, dz);
      const ring = [[-w, -w], [w, -w], [w, w], [-w, w]], out = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      ring.forEach((a, i) => { const c = ring[(i + 1) % 4]; K.quad(K.solid, [at(0, ...a), at(0, ...c), at(1, ...c), at(1, ...a)], F.N(out[i][0], 0, out[i][1]), K.C(gold, 1.15), METAL); });
      const [tu, tv] = P(sd * 0.11, 0, 0);
      K.ball(tu, tv, t + 0.136, 0.01, gold, 1.2, 10, METAL);
    }
    K.ball(u, v, t, 0.024, gold, 1.05, 12, METAL);
  } },
};

// Letters at most `h` tall, and no wider than `w`
const fit = (text, w, h) => Math.min(h, w * h / Math.max(1e-3, legendWidth(String(text).toUpperCase(), h)));
// Lettering on the piece's front face at depth z, centred at x as seen from in front, y up, h tall.
function lettering(K, F, text, x, y, z, h, hex, emis = 0) {
  const n = F.N(0, 0, 1);
  legend({ plate: (ps, col, e) => K.quad(K.solid, ps.map(([a, b]) => F.P(x - a, b, z)), n, col, e > 0.5 ? GLOW : MATTE, null, true) }, String(text).toUpperCase(), 0, y, h, K.C(hex, emis ? 2 : 1), emis);
}

// A bookie's board over his window (plugins/bookie `room.boards`): a slate in a brass frame on the wall above the
// window, THE BOOK across its head and a line for each game on the air, both prices chalked up, a shut book struck
// through. It's drawn into the room's mesh, and the Stage rebuilds it when the board changes (room-stage.js
// roomBoard), which is a few times a game. It decides nothing: a slip is the ordinary `punt` at the price punt reads.
const BOARD_ROWS = 4;
function bookBoard(K, F, p, lamp) {
  const { pbox } = F, bk = p.board.book, hw = p.w / 2, hd = p.d / 2;
  const roof = Number(K.L?.spec?.h) || p.h + 1.8;
  const y0 = p.h + 0.12, y1 = Math.min(roof - 0.12, y0 + 1.5), z = -hd + 0.04, H = y1 - y0;
  if (H < 0.6) return;
  pbox(-hw, hw, y0, y1, z - 0.03, z, '#8a7a4a', 1.05, null, METAL);                           // the brass frame
  pbox(-hw + 0.05, hw - 0.05, y0 + 0.05, y1 - 0.05, z, z + 0.012, '#1c2420', 1, null, MATTE); // the slate
  const face = z + 0.014, chalk = '#e8e4d8', dim = '#7a7a70', gold = lamp ? '#ffd27a' : '#b89a58';
  const head = Math.min(0.15, H * 0.14), row = (H - 0.12 - head * 1.6) / BOARD_ROWS, th = Math.min(0.085, row * 0.55);
  lettering(K, F, 'The Book', 0, y1 - 0.08 - head / 2, face, fit('The Book', p.w - 0.3, head), gold, lamp ? 1 : 0);
  const games = (bk.games || []).slice(0, BOARD_ROWS);
  const lineY = (i) => y1 - 0.1 - head * 1.6 - row * (i + 0.5);
  if (!bk.by) { lettering(K, F, 'Back soon', 0, lineY(1), face, fit('Back soon', p.w - 0.4, th), chalk, 0); return; }
  if (!games.length) { lettering(K, F, 'Nothing on', 0, lineY(1), face, fit('Nothing on', p.w - 0.4, th), chalk, 0); return; }
  // each side's name shortened to its last word (the club, not the town), its price after it
  const club = (n) => String(n || '').trim().split(/\s+/).pop().slice(0, 10);
  const price = (o) => (Number.isFinite(o) ? o.toFixed(2) : '--');
  const half = hw - 0.12;
  games.forEach((g, i) => {
    const y = lineY(i), col = g.open ? chalk : dim;
    const L = `${club(g.away)} ${price(g.awayOdds)}`, R = `${club(g.home)} ${price(g.homeOdds)}`;
    // the piece's +x is on your left as you face it, so the away side (written first) is at +x
    lettering(K, F, L, half / 2 + 0.06, y, face, fit(L, half - 0.12, th), col, 0);
    lettering(K, F, R, -half / 2 - 0.06, y, face, fit(R, half - 0.12, th), col, 0);
    lettering(K, F, 'v', 0, y, face, th * 0.7, dim, 0);
    // a shut book is struck through
    if (!g.open) pbox(-half, half, y - 0.006, y + 0.006, face, face + 0.003, '#c8c4b8', 1, null, MATTE);
  });
}

// The Cup turned at the piece's (x, z), its foot at y.
function cup(K, F, sport, x, y, z) {
  const C = CUPS[sport], s = FT * C.scale, [u, v] = F.P(x, 0, z);
  for (const [rim, prof] of C.parts) K.lathe(u, v, prof.map(([r, h]) => [r * s, y + h * s]), CUP_COL[rim], rim === 'gold' ? 1.12 : 1.06, 18, METAL);
  if (C.handles) {
    const H = C.handles;
    for (const sd of [-1, 1]) for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + Math.PI * i / 6, [bu, bv] = F.P(x + sd * (H.r + Math.cos(a) * H.ring) * s, 0, z);
      K.ball(bu, bv, y + (H.y + Math.sin(a) * H.ring) * s, 0.032, CUP_COL.gold, 1.12, 8, METAL);
    }
  }
}

// Where a trophy case's Cup stands in its piece: its foot and top, metres up from the room's floor, and how far out
// it reaches, for the close-up's camera (panels/room-closeup.js). The case's plinth is `ph` below.
// A Cup that has grown a barrel (shared/cup-design.js: a hundred seasons a barrel) stands taller, and the plinth comes
// down to take it, so its top stays clear of the lid.
// ⚠ A CASE THAT NAMES NOTHING HOLDS NOTHING ('holds' false): it used to be given the hockey Cup, so somebody's award
// case stood with the league's Cup in it.
export function trophyCup(p) {
  const design = cupDesign(p.cup, Array.isArray(p.rolls) ? p.rolls.length : 0), award = (!design && Object.hasOwn(AWARDS, p.cup || '') && AWARDS[p.cup]) || null;
  const turned = !design && !award && Object.hasOwn(CUPS, p.cup || ''), tall = design?.height ?? award?.tall ?? (turned ? 0.84 : 0);
  const ph = Math.max(0.3, Math.min(1.0, p.h * 0.45, p.h - 0.08 - 0.07 - tall - 0.06)), foot = (p.y0 || 0) + ph + 0.07;
  return { design, award, turned, holds: !!(design || award || turned), ph, foot, top: foot + tall, r: design?.radius ?? award?.r ?? 0.22, lid: (p.y0 || 0) + p.h - 0.08 };
}

// A banner's cloth, which hangs from the top of its piece: the rod's height, the foot of the cloth's sides and the
// tip of its point, metres up the piece. The piece runs to the floor so it can be hung at any height by its `h`.
export function bannerCloth(p) {
  const top = p.h - 0.12, len = Math.min(2.3, Math.max(0.8, top - 0.3));
  return { top, foot: top - len + 0.45, tip: top - len };
}

// Called from room-mesh.js drawPiece with the piece's own frame; true when it drew the piece.
export function drawStadiumForm(K, F, p) {
  const { P, pbox } = F, w = p.w, d = p.d, h = p.h, hw = w / 2, hd = d / 2;
  const lamp = K.lampOn !== false;
  // the venue's house style (spec.stadium): its colours on the frames, and its signs painted in its own faces over
  // the plates (panels/stadium-signs.js), so the stroke lettering here is only for a room with no style
  const ST = K.L?.spec?.stadium || null, hx = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : d);
  const FRAME = hx(ST?.frame, '#2e4a5e'), ACCENT = hx(ST?.accent, '#c9a24a');
  switch (p.form) {
    case 'resurfacer': return true;   // GLASS's machine, stood here by panels/room-machine.js
    case 'vendor': return true;       // a vending machine that slides out from its wall: panels/room-vendor.js draws it
    case 'boxoffice': {
      // a ticket window: a panelled counter to the sill, a glass screen over it behind a grille of bars with a slot
      // under it, the frame in painted steel, a lit band over the top lettered with the row's `label`
      const sill = 1.05, top = h - 0.42, frame = FRAME, ply = { t: 'roomWood', c: '#6a4e34' };
      pbox(-hw, hw, 0, 0.1, -hd, hd - 0.04, '#1b1c1e', 1, null, SATIN);
      pbox(-hw, hw, 0.1, sill - 0.04, -hd, hd - 0.02, '#7a5a3c', 1, ply, SATIN);
      for (let i = 1; i < 4; i++) { const x = -hw + i * w / 4; pbox(x - 0.015, x + 0.015, 0.14, sill - 0.08, hd - 0.02, hd, '#4a3424', 1, null, SATIN); }
      pbox(-hw - 0.03, hw + 0.03, sill - 0.04, sill, -hd, hd + 0.1, '#c8ccd0', 1, { t: 'roomSteel', c: '#b8bcc0' }, METAL);
      // the frame, the screen and its bars
      for (const s of [-1, 1]) pbox(s < 0 ? -hw : hw - 0.08, s < 0 ? -hw + 0.08 : hw, sill, top, -hd, hd - 0.1, frame, 1, null, SATIN);
      pbox(-hw, hw, top, top + 0.08, -hd, hd - 0.08, frame, 1, null, SATIN);
      K.quad(K.glass, [P(-hw + 0.08, sill + 0.16, hd - 0.2), P(hw - 0.08, sill + 0.16, hd - 0.2), P(hw - 0.08, top, hd - 0.2), P(-hw + 0.08, top, hd - 0.2)], F.N(0, 0, 1), [0.78, 0.84, 0.88], GLOSS, null, true);
      const bars = Math.max(6, Math.round((w - 0.16) / 0.11));
      for (let i = 1; i < bars; i++) { const x = -hw + 0.08 + i * (w - 0.16) / bars; pbox(x - 0.008, x + 0.008, sill + 0.16, top, hd - 0.15, hd - 0.134, DARKSTEEL, 1, null, METAL); }
      pbox(-hw + 0.08, hw - 0.08, sill + 0.13, sill + 0.17, hd - 0.16, hd - 0.12, DARKSTEEL, 1, null, METAL);
      // the slot: a dished steel tray through the screen's foot, dark inside
      pbox(-0.22, 0.22, sill, sill + 0.025, hd - 0.32, hd + 0.08, '#a4aab0', 1.02, null, METAL);
      pbox(-0.18, 0.18, sill + 0.025, sill + 0.13, hd - 0.21, hd - 0.19, '#0c0d0f', 1, null, MATTE);
      // behind the glass: the clerk's shelf, a roll of tickets on it and a lamp over it
      pbox(-hw + 0.1, hw - 0.1, 0.9, 0.94, -hd + 0.04, hd - 0.24, '#5a4430', 1, null, SATIN);
      const [ru, rv] = P(hw - 0.45, 0, hd - 0.4);
      K.lathe(ru, rv, [[0, 0.94], [0.06, 0.94], [0.06, 1.0], [0, 1.0]], '#d8c8a0', 1.05, 12, MATTE);
      if (lamp) pbox(-hw + 0.2, hw - 0.2, top - 0.03, top - 0.01, -hd + 0.1, hd - 0.3, '#fff0d0', 1.9, null, LAMP);
      // the lit band and its letters
      pbox(-hw - 0.04, hw + 0.04, top + 0.08, h, -hd, hd - 0.02, '#14181c', 1, null, SATIN);
      pbox(-hw + 0.04, hw - 0.04, top + 0.12, h - 0.04, hd - 0.02, hd, ST ? '#0c0c10' : lamp ? '#ffe9b8' : '#3a3628', ST ? 1 : lamp ? 1.45 : 1, null, lamp && !ST ? GLOW : MATTE);
      if (!ST) lettering(K, F, p.label || 'Tickets', 0, (top + 0.12 + h - 0.04) / 2, hd + 0.004, fit(p.label || 'Tickets', w - 0.3, Math.min(0.2, (h - top - 0.2) * 0.62)), '#3a1c10', 0);
      if (p.board?.book) bookBoard(K, F, p, lamp);
      return true;
    }
    case 'packs': {
      // a card machine: a deep steel cabinet, its front a lit window onto coils of foil packs in rows, a header
      // lettered CARDS, a keypad and a coin slot down the right, and a flap at the foot where the pack drops
      const body = ST ? FRAME : '#1e2a3c', glow = lamp ? 1.5 : 1;
      pbox(-hw + 0.02, hw - 0.02, 0, 0.06, -hd + 0.02, hd - 0.04, '#0c0d0f', 1, null, MATTE);
      const wx0 = -hw + 0.06, wx1 = hw - 0.24, wy0 = 0.5, wy1 = h - 0.32, zb = hd - 0.46;
      // the cabinet is a shell round its window: the back, the frame and the keypad's column, so what's in the window shows
      pbox(-hw, hw, 0.06, h, -hd, zb, body, 1, null, SATIN);
      pbox(-hw, wx0, 0.06, h, zb, hd - 0.02, body, 1, null, SATIN);
      pbox(wx1, hw, 0.06, h, zb, hd - 0.02, body, 1, null, SATIN);
      pbox(wx0, wx1, 0.06, wy0, zb, hd - 0.02, body, 1, null, SATIN);
      pbox(wx0, wx1, wy1, h, zb, hd - 0.02, body, 1, null, SATIN);
      pbox(wx0, wx1, wy0, wy1, zb, zb + 0.02, lamp ? '#f2f6ff' : '#3a4048', lamp ? 1.3 : 1, null, lamp ? GLOW : MATTE);
      const rows = 5, cols = 4, PACK = ['#d23c3c', '#2a7ad8', '#e8b42a', '#2aa86a', '#9a4ad8'];
      for (let r = 0; r < rows; r++) {
        const y = wy0 + 0.06 + r * (wy1 - wy0 - 0.08) / rows;
        pbox(wx0 + 0.02, wx1 - 0.02, y - 0.012, y, hd - 0.42, hd - 0.1, CHROME, 1, null, METAL);
        for (let c = 0; c < cols; c++) { const x = wx0 + 0.05 + (c + 0.5) * (wx1 - wx0 - 0.1) / cols; pbox(x - 0.05, x + 0.05, y, y + 0.13, hd - 0.16, hd - 0.12, PACK[(r + c) % PACK.length], 1.1, null, GLOSS); }
      }
      K.quad(K.glass, [P(wx0, wy0, hd - 0.02), P(wx1, wy0, hd - 0.02), P(wx1, wy1, hd - 0.02), P(wx0, wy1, hd - 0.02)], F.N(0, 0, 1), [0.82, 0.88, 0.92], GLOSS, null, true);
      // the header, lit
      pbox(-hw + 0.04, hw - 0.04, h - 0.27, h - 0.05, hd - 0.02, hd, ST ? '#0a0a0e' : lamp ? '#ff4a8a' : '#4a2232', ST ? 1 : glow, null, lamp && !ST ? GLOW : MATTE);
      if (!ST) lettering(K, F, p.label || 'Cards', 0, h - 0.16, hd + 0.004, fit(p.label || 'Cards', w - 0.2, 0.13), '#ffffff', lamp ? 1 : 0);
      // the keypad and the coin slot
      const kx = hw - 0.13;
      pbox(kx - 0.08, kx + 0.08, 1.0, 1.28, hd - 0.02, hd + 0.004, '#0a0c10', 1, null, GLOSS);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) pbox(kx - 0.06 + c * 0.04, kx - 0.04 + c * 0.04, 1.03 + r * 0.06, 1.06 + r * 0.06, hd + 0.004, hd + 0.012, '#c8ccd0', 1.05, null, METAL);
      pbox(kx - 0.025, kx + 0.025, 0.86, 0.94, hd - 0.02, hd + 0.01, '#9aa0a6', 1.05, null, METAL);
      pbox(-hw + 0.12, hw - 0.3, 0.14, 0.34, hd - 0.02, hd + 0.006, '#0c0d0f', 1, null, GLOSS);
      return true;
    }
    case 'trophy': {
      // the Cup in its case: a stone plinth with a brass plate, a glass box on it with a downlight in its lid, and
      // the Cup or award it names on a velvet cushion inside
      const { ph, design, award, turned } = trophyCup(p), stone = { t: 'roomStone', c: '#cfc8bb' };
      pbox(-hw, hw, 0, 0.08, -hd, hd, '#2a2622', 1, null, SATIN);
      pbox(-hw + 0.05, hw - 0.05, 0.08, ph - 0.05, -hd + 0.05, hd - 0.05, '#e0d8cc', 1, stone, SATIN);
      pbox(-hw, hw, ph - 0.05, ph, -hd, hd, '#2a2622', 1, null, SATIN);
      pbox(-0.32, 0.32, ph * 0.5 - 0.02, ph * 0.5 + 0.18, hd - 0.05, hd - 0.04, ACCENT, 1.1, null, METAL);
      // the case: four glass sides on a steel frame, and the lid
      const g0 = ph, g1 = h - 0.08, e = 0.04;
      for (const [x, z] of [[-hw + e, -hd + e], [hw - e, -hd + e], [-hw + e, hd - e], [hw - e, hd - e]]) pbox(x - 0.015, x + 0.015, g0, g1, z - 0.015, z + 0.015, '#2b2f34', 1, null, METAL);
      const pane = (a, b) => K.quad(K.glass, [P(a[0], g0, a[1]), P(b[0], g0, b[1]), P(b[0], g1, b[1]), P(a[0], g1, a[1])], F.N(b[1] - a[1], 0, a[0] - b[0]), [0.84, 0.9, 0.94], GLOSS, null, true);
      pane([-hw + e, hd - e], [hw - e, hd - e]); pane([hw - e, hd - e], [hw - e, -hd + e]); pane([hw - e, -hd + e], [-hw + e, -hd + e]); pane([-hw + e, -hd + e], [-hw + e, hd - e]);
      pbox(-hw, hw, g1, h, -hd, hd, '#1f2226', 1, null, METAL);
      if (lamp) pbox(-0.12, 0.12, g1 - 0.012, g1, -0.12, 0.12, '#fff4dc', 2.2, null, LAMP);
      // the cushion and the Cup
      const [cu, cv] = P(0, 0, 0);
      K.lathe(cu, cv, [[0, g0], [0.24, g0], [0.26, g0 + 0.04], [0.2, g0 + 0.07], [0, g0 + 0.075]], '#5a1424', 1, 16, SATIN);
      // a Cup with a design (shared/cup-design.js) is turned in polished chrome and gold with its winners cut into it
      // (gl/room-cup.js), to be looked at close up; one without is the plain turned shape below
      if (design) drawCup(K, F, design, 0, g0 + 0.07, 0, { rolls: p.rolls, inscription: p.inscription });
      else if (award) award.draw(K, F, g0 + 0.07);
      else if (turned) cup(K, F, p.cup, 0, g0 + 0.07, 0);
      return true;
    }
    case 'champion': {
      // the last champion's board: a deep frame on the wall, its face dark. panels/room-stadium.js lays the club's crest
      // and colour bands over the face, lit, and the room takes their colour; with nobody crowned it stays as it is here
      const fr = '#1c1a18', gold = ACCENT;
      pbox(-hw, hw, 0.35, h, -hd, hd, fr, 1, null, SATIN);
      pbox(-hw + 0.06, hw - 0.06, 0.41, h - 0.06, hd - 0.02, hd, '#0d0e10', 1, null, MATTE);
      for (const y of [0.38, h - 0.03]) pbox(-hw, hw, y - 0.015, y + 0.015, hd, hd + 0.01, gold, 1.08, null, METAL);
      for (const x of [-hw + 0.03, hw - 0.03]) pbox(x - 0.015, x + 0.015, 0.36, h, hd, hd + 0.01, gold, 1.08, null, METAL);
      // a brass plate under it for the season
      pbox(-0.32, 0.32, 0.1, 0.28, hd - 0.04, hd, gold, 1.05, null, METAL);
      return true;
    }
    case 'seatdoor': {
      // a door into the seats: a concrete portal standing out from the wall, a flight of steps inside it going up and
      // away from you to the light of the bowl at the back, a handrail, and a lit sign over the mouth with the
      // sections it leads to (`look.label`). The wall behind is never cut: the portal is the stairwell's own block.
      // the portal in the venue's frame colour where it has one, faced in brick or concrete as the venue says
      const face = ST?.portal === 'brick' ? { t: 'roomBrick', c: hx(ST?.brick, '#9a5a40') } : { t: 'roomStone', c: '#8c8a84' }, conc = face, oh = h - 0.55, ow = Math.max(0.9, w - 0.5), cw = '#8a8882';
      // an architrave round the mouth in the frame colour, a gilt line inside it
      for (const [x0, x1, y0, y1, k, c, m] of [[-ow / 2 - 0.1, -ow / 2, 0, oh + 0.1, 1, FRAME, SATIN], [ow / 2, ow / 2 + 0.1, 0, oh + 0.1, 1, FRAME, SATIN], [-ow / 2 - 0.1, ow / 2 + 0.1, oh, oh + 0.1, 1, FRAME, SATIN],
        [-ow / 2 - 0.03, -ow / 2 - 0.015, 0, oh + 0.03, 1.08, ACCENT, METAL], [ow / 2 + 0.015, ow / 2 + 0.03, 0, oh + 0.03, 1.08, ACCENT, METAL], [-ow / 2 - 0.03, ow / 2 + 0.03, oh + 0.015, oh + 0.03, 1.08, ACCENT, METAL]])
        pbox(x0, x1, y0, y1, hd, hd + (c === FRAME ? 0.03 : 0.04), c, k, null, m);
      pbox(-hw, -ow / 2, 0, h, -hd, hd, cw, 1, conc, MATTE);
      pbox(ow / 2, hw, 0, h, -hd, hd, cw, 1, conc, MATTE);
      pbox(-ow / 2, ow / 2, oh, h, -hd, hd, cw, 1, conc, MATTE);
      // the stairwell's lining, dark, and its steps rising to the back, each nosed in yellow
      for (const s of [-1, 1]) pbox(s * ow / 2 - (s > 0 ? 0.02 : 0), s * ow / 2 + (s < 0 ? 0.02 : 0), 0, oh, -hd, hd - 0.02, '#26262a', 1, null, MATTE);
      pbox(-ow / 2, ow / 2, oh - 0.02, oh, -hd, hd - 0.02, '#1a1a1d', 1, null, MATTE);
      const n = Math.max(3, Math.floor((d - 0.2) / 0.26)), go = (d - 0.2) / n;
      for (let i = 0; i < n; i++) {
        const z1 = hd - 0.1 - i * go, rise = 0.17 * (i + 1);
        pbox(-ow / 2 + 0.02, ow / 2 - 0.02, 0, rise, -hd, z1, i % 2 ? '#3a3a3c' : '#444446', 1, null, MATTE);
        pbox(-ow / 2 + 0.02, ow / 2 - 0.02, rise - 0.012, rise + 0.002, z1 - 0.04, z1 + 0.002, '#d8c040', 1.1, null, MATTE);
      }
      // the bowl's light at the top of the steps
      const top = 0.17 * n;
      pbox(-ow / 2 + 0.02, ow / 2 - 0.02, top, oh - 0.02, -hd, -hd + 0.02, lamp ? '#9fb6d8' : '#2a3038', lamp ? 0.72 : 1, null, lamp ? GLOW : MATTE);
      // the far side of the bowl against it: rows of seat backs climbing away, and a rail across the top step
      for (let i = 0; i < 4; i++) { const y = top + 0.12 + i * (oh - top - 0.3) / 4; pbox(-ow / 2 + 0.02, ow / 2 - 0.02, y, y + 0.05, -hd + 0.02, -hd + 0.03, '#2a3a52', 1, null, MATTE); for (let x = -ow / 2 + 0.1; x < ow / 2 - 0.05; x += 0.14) pbox(x, x + 0.08, y + 0.05, y + 0.1, -hd + 0.02, -hd + 0.03, '#3a4c66', 1, null, MATTE); }
      pbox(-ow / 2 + 0.02, ow / 2 - 0.02, top + 0.9, top + 0.93, -hd + 0.05, -hd + 0.08, CHROME, 1.05, null, METAL);
      pbox(ow / 2 - 0.09, ow / 2 - 0.06, 0.9, 0.94, -hd, hd, CHROME, 1.05, null, METAL);
      // the sign, its letters as wide as the plate allows
      // (a styled venue's lightbox is its decal, which is light: the plate under it stays dark, or the two add up to white)
      pbox(-ow / 2, ow / 2, oh + 0.07, h - 0.07, hd, hd + 0.05, ST ? '#0c0c10' : lamp ? '#ffffff' : '#555555', ST ? 1 : lamp ? 1.35 : 1, null, lamp && !ST ? GLOW : MATTE);
      const label = p.label || 'Seats', lh = Math.min(0.24, (h - oh - 0.14) * 0.7, (ow - 0.16) * 0.24 / Math.max(0.24, legendWidth(String(label).toUpperCase(), 0.24)));
      if (!ST) lettering(K, F, label, 0, (oh + h) / 2, hd + 0.054, lh, '#1a2a5a', 0);
      return true;
    }
    case 'urinal': {
      // a wall urinal: a porcelain bowl standing off a back plate, a chrome flush pipe down to it, a privacy panel on
      // each side, at the height a man uses one
      const y0 = 0.42, y1 = Math.min(h + 0.4, 1.12);
      pbox(-hw + 0.02, hw - 0.02, y0, y1, -hd, -hd + 0.06, PORCELAIN, 1.04, null, GLOSS);
      K.rounded(...F.alongY(), y0, y1 - 0.12, -hw + 0.04, hw - 0.04, -hd + 0.05, hd - 0.04, 0.12, PORCELAIN, 1.06, GLOSS);
      pbox(-hw + 0.08, hw - 0.08, y0 + 0.24, y0 + 0.27, -hd + 0.1, hd - 0.06, '#c8ccc8', 1, null, GLOSS);
      pbox(-0.012, 0.012, y1, 1.42, -hd + 0.02, -hd + 0.044, CHROME, 1.1, null, METAL);
      pbox(-0.04, 0.04, 1.3, 1.38, -hd + 0.01, -hd + 0.07, CHROME, 1.1, null, METAL);
      for (const s of [-1, 1]) pbox(s * (hw + 0.12) - 0.012, s * (hw + 0.12) + 0.012, 0.35, 1.5, -hd, hd + 0.08, '#4a5a66', 1, null, SATIN);
      return true;
    }
    case 'urinaltrough': {
      // a trough: a long stainless channel at knee height on two brackets, a tiled splash back, the flush pipe along
      // its top with a spray rose every 0.6 m
      const ty = 0.6;
      pbox(-hw, hw, 0, h, -hd, -hd + 0.03, '#dfe6e6', 1, { t: 'roomTile', c: '#e2e8e8' }, GLOSS);
      pbox(-hw, hw, ty - 0.22, ty, -hd + 0.03, hd, '#b4bac0', 1.05, { t: 'roomSteel', c: '#b8bec4' }, METAL);
      pbox(-hw + 0.04, hw - 0.04, ty - 0.02, ty + 0.001, -hd + 0.07, hd - 0.04, '#5a6066', 1, null, METAL);
      for (const x of [-hw + 0.2, hw - 0.2]) pbox(x - 0.02, x + 0.02, 0, ty - 0.22, -hd + 0.03, -hd + 0.12, DARKSTEEL, 1, null, METAL);
      pbox(-hw, hw, h - 0.06, h - 0.03, -hd + 0.03, -hd + 0.06, CHROME, 1.1, null, METAL);
      for (let x = -hw + 0.3; x < hw - 0.2; x += 0.6) pbox(x - 0.03, x + 0.03, h - 0.1, h - 0.06, -hd + 0.04, -hd + 0.09, CHROME, 1.1, null, METAL);
      return true;
    }
    case 'cubicle': {
      // a cubicle: two laminate side panels on steel feet, standing off the floor, a door in its frame at the front
      // stood ajar on the hinge side, the pan at the back with its cistern, a roll and a coat hook
      const pan = '#efefea', lam = '#5d7d8a', top = h, gap = 0.15, t = 0.03;
      for (const s of [-1, 1]) {
        const x = s * (hw - t / 2);
        pbox(x - t / 2, x + t / 2, gap, top, -hd, hd - 0.04, lam, 1, null, SATIN);
        for (const z of [-hd + 0.1, hd - 0.12]) pbox(x - 0.02, x + 0.02, 0, gap, z - 0.02, z + 0.02, CHROME, 1.05, null, METAL);
      }
      // the front: a header rail over the doorway and the door, swung in 70 degrees about the left jamb
      pbox(-hw, hw, top - 0.04, top, hd - 0.06, hd - 0.02, '#4a5a64', 1, null, METAL);
      const dw = w - 2 * t - 0.02, a = 70 * Math.PI / 180, hx = -hw + t, hz = hd - 0.05;
      const doorAt = (s, y, zOff = 0) => P(hx + Math.cos(a) * s, y, hz - Math.sin(a) * s + zOff);
      const dn = F.N(Math.sin(a), 0, Math.cos(a));
      for (const [z, k] of [[0.015, 1], [-0.015, 0.9]]) K.quad(K.solid, [doorAt(0, gap, z), doorAt(dw, gap, z), doorAt(dw, top - 0.06, z), doorAt(0, top - 0.06, z)], z > 0 ? dn : F.N(-Math.sin(a), 0, -Math.cos(a)), K.C(lam, k), SATIN);
      const [lu, lv] = doorAt(dw - 0.08, 0);
      K.ball(lu, lv, 1.0, 0.025, CHROME, 1.1, 8, METAL);
      // the pan and cistern at the back
      const [pu, pv] = P(0, 0, -hd + 0.42);
      K.lathe(pu, pv, [[0.12, 0], [0.16, 0.05], [0.18, 0.3], [0.2, 0.4], [0.17, 0.42], [0, 0.42]], pan, 1.04, 16, GLOSS);
      pbox(-0.2, 0.2, 0.42, 0.44, -hd + 0.2, -hd + 0.64, '#202022', 1, null, GLOSS);
      pbox(-0.2, 0.2, 0.44, 0.84, -hd + 0.02, -hd + 0.2, pan, 1.03, null, GLOSS);
      pbox(-0.05, 0.05, 0.84, 0.86, -hd + 0.07, -hd + 0.14, CHROME, 1.1, null, METAL);
      // a roll on the right panel, a hook on the back of the door
      const [ru, rv] = P(hw - t - 0.08, 0, -hd + 0.75);
      K.lathe(ru, rv, [[0, 0.7], [0.055, 0.7], [0.055, 0.8], [0, 0.8]], '#f6f6f2', 1.02, 12, MATTE);
      return true;
    }
    case 'balustrade': {
      // the edge of a terrace over the ice: glass panels between steel posts, a kick plate along the foot and a handrail
      // in the venue's frame colour along the top, so you see the ice below through it and lean on the rail
      const n = Math.max(1, Math.round(w / 1.5)), post = 0.05, kick = 0.12, rail = 0.06, top = h;
      pbox(-hw, hw, 0, kick, -0.03, 0.03, '#2a2c30', 1, null, METAL);
      for (let i = 0; i <= n; i++) { const x = -hw + i * w / n; pbox(x - post / 2, x + post / 2, 0, top - rail, -post / 2, post / 2, CHROME, 1.05, null, METAL); }
      for (let i = 0; i < n; i++) {
        const x0 = -hw + i * w / n + post / 2 + 0.01, x1 = -hw + (i + 1) * w / n - post / 2 - 0.01;
        K.quad(K.glass, [P(x0, kick + 0.02, 0), P(x1, kick + 0.02, 0), P(x1, top - rail - 0.04, 0), P(x0, top - rail - 0.04, 0)], F.N(0, 0, 1), [0.86, 0.92, 0.96], GLOSS, null, true);
      }
      K.rounded(...F.alongX(), -hw - 0.04, hw + 0.04, -0.05, 0.05, top - rail, top, 0.025, FRAME, 1.05, SATIN);
      return true;
    }
    case 'turnstile': {
      // a turnstile: a brushed steel cabinet on a plinth, its length along the way through, a lid with a reader lit green
      // on the end you come up to, and three arms on a hub at hip height across the lane on its right. The lane is
      // the gap to the next one: the piece is only the cabinet and the arm over the lane is in the air
      const steel = '#b8bec4', tall = Math.min(h, 1.02), hub = 0.86;
      pbox(-hw, hw, 0, 0.06, -hd, hd, '#2a2c30', 1, null, METAL);
      K.rounded(...F.alongY(), 0.06, tall - 0.06, -hw + 0.02, hw - 0.02, -hd + 0.02, hd - 0.02, 0.05, steel, 1.05, METAL);
      pbox(-hw - 0.02, hw + 0.02, tall - 0.06, tall, -hd - 0.02, hd + 0.02, '#d8dde2', 1.08, null, METAL);
      // the reader: a black glass slope on the lid's front end, a green arrow lit in it
      pbox(-hw + 0.04, hw - 0.04, tall, tall + 0.03, hd - 0.2, hd - 0.04, '#0c0e10', 1, null, GLOSS);
      pbox(-0.03, 0.03, tall + 0.03, tall + 0.035, hd - 0.16, hd - 0.08, lamp ? '#40e070' : '#1a3a22', lamp ? 1.8 : 1, null, lamp ? GLOW : MATTE);
      // the hub on the lane side (+x), and the three arms off it, one level across the lane and two dropped behind it
      pbox(hw, hw + 0.05, hub - 0.08, hub + 0.08, -0.08, 0.08, CHROME, 1.08, null, METAL);
      for (const [a, k] of [[0, 1], [2.09, 0.6], [-2.09, 0.6]]) {
        const ca = Math.cos(a), sa = Math.sin(a), len = 0.5;
        // each arm a short run of boxes out from the hub, in the plane across the lane: x out, y and z by its angle
        for (let i = 0; i < 6; i++) {
          const t0 = 0.05 + i * len / 6, t1 = t0 + len / 6, x0 = hw + 0.05 + t0 * ca * k, x1 = hw + 0.05 + t1 * ca * k, z0 = t0 * sa, z1 = t1 * sa, y0 = hub - (1 - k) * t0 * 0.9, y1 = hub - (1 - k) * t1 * 0.9;
          pbox(Math.min(x0, x1) - 0.016, Math.max(x0, x1) + 0.016, Math.min(y0, y1) - 0.016, Math.max(y0, y1) + 0.016, Math.min(z0, z1) - 0.016, Math.max(z0, z1) + 0.016, CHROME, 1.06, null, METAL);
        }
      }
      // the venue's colour as a band round the cabinet under the lid
      pbox(-hw + 0.015, hw - 0.015, tall - 0.16, tall - 0.12, -hd + 0.015, hd - 0.015, FRAME, 1, null, SATIN);
      return true;
    }
    case 'banner': {
      // a club's banner on the wall: a brass rod on two brackets with finials, the cloth hanging from it in the club's
      // first colour, edged in its second, cut to a point at the foot with a tassel, and a band of its third over the
      // point. panels/room-stadium.js paints the crest and the name on the cloth from `club` (plugins/stands
      // champions.js, `flags.club_banner`); with no club it's the venue's colours, blank.
      const cols = (p.club?.colours || []).filter((x) => /^#[0-9a-f]{6}$/i.test(x));
      const field = cols[0] || FRAME, edge = cols[1] || ACCENT, band = cols[2] || cols[1] || ACCENT;
      const { top, foot, tip } = bannerCloth(p), z = 0.02, cw = hw - 0.06;
      // the rod, its brackets back to the wall and a ball on each end
      K.rounded(...F.alongX(), -hw - 0.02, hw + 0.02, z - 0.012, z + 0.012, top, top + 0.024, 0.01, ACCENT, 1.1, METAL);
      for (const s of [-1, 1]) {
        pbox(s * (hw - 0.12) - 0.012, s * (hw - 0.12) + 0.012, top - 0.01, top + 0.03, -hd, z, ACCENT, 1.05, null, METAL);
        const [bu, bv] = P(s * (hw + 0.05), 0, z);
        K.ball(bu, bv, top + 0.012, 0.035, ACCENT, 1.12, 10, METAL);
      }
      // the cloth: the field, the edging down both sides and along the top, all a hair proud of each other
      pbox(-cw, cw, foot, top - 0.02, z - 0.008, z + 0.004, field, 1, null, MATTE);
      for (const s of [-1, 1]) pbox(s * cw - (s > 0 ? 0.06 : 0), s * cw + (s < 0 ? 0.06 : 0), foot, top - 0.02, z + 0.004, z + 0.008, edge, 1, null, MATTE);
      pbox(-cw, cw, top - 0.12, top - 0.02, z + 0.004, z + 0.008, edge, 1, null, MATTE);
      // the point: the field narrowing to the tip, banded, and a gold tassel off it
      const n = F.N(0, 0, 1), C = (hex) => K.C(hex, 1);
      K.quad(K.solid, [P(-cw, foot, z + 0.004), P(cw, foot, z + 0.004), P(0, tip + 0.08, z + 0.004), P(0, tip + 0.08, z + 0.004)], n, C(field), MATTE, null, true);
      K.quad(K.solid, [P(-cw, foot + 0.001, z + 0.007), P(cw, foot + 0.001, z + 0.007), P(cw * 0.78, foot - 0.09, z + 0.007), P(-cw * 0.78, foot - 0.09, z + 0.007)], n, C(band), MATTE, null, true);
      const [tu, tv] = P(0, 0, z + 0.01);
      K.lathe(tu, tv, [[0, tip + 0.08], [0.018, tip + 0.06], [0.03, tip - 0.02], [0.034, tip - 0.06], [0, tip - 0.06]], ACCENT, 1.05, 8, MATTE);
      return true;
    }
    case 'grill': {
      // a concession grill, served over: a steel counter faced in the venue's enamel with a gilt rail, a sneeze guard
      // leaning out over the front, and on the cook's side (behind, -z) a flat-top with patties on it, a roller grill
      // of franks, a bun warmer, the pumps (mustard, ketchup, relish), a stack of paper boats and a beer tower
      const top = Math.min(h, 1.02), back = -hd + 0.05, steel = { t: 'roomSteel', c: '#b8bec4' };
      pbox(-hw, hw, 0, 0.1, -hd + 0.04, hd - 0.06, '#151618', 1, null, MATTE);
      pbox(-hw, hw, 0.1, top - 0.05, -hd, hd - 0.04, '#9aa0a6', 1, steel, METAL);
      // the front: enamel panels in the frame colour with the accent as a band and a gilt rail
      pbox(-hw + 0.02, hw - 0.02, 0.14, top - 0.1, hd - 0.04, hd, FRAME, 1, null, GLOSS);
      pbox(-hw + 0.02, hw - 0.02, 0.5, 0.58, hd, hd + 0.006, ACCENT, 1.08, null, METAL);
      const panels = Math.max(2, Math.round(w / 1.2));
      for (let i = 1; i < panels; i++) { const x = -hw + i * w / panels; pbox(x - 0.012, x + 0.012, 0.14, top - 0.1, hd, hd + 0.008, ACCENT, 1.05, null, METAL); }
      // the worktop and the customers' ledge, and the sneeze guard on two posts
      pbox(-hw - 0.02, hw + 0.02, top - 0.05, top, -hd, hd + 0.02, '#c8ccd0', 1.05, steel, METAL);
      pbox(-hw, hw, top - 0.02, top + 0.02, hd - 0.02, hd + 0.16, '#d8dde2', 1.05, null, METAL);
      for (const s of [-1, 0, 1]) pbox(s * (hw - 0.1) - 0.012, s * (hw - 0.1) + 0.012, top, top + 0.42, hd - 0.14, hd - 0.12, CHROME, 1.08, null, METAL);
      K.quad(K.glass, [P(-hw + 0.06, top + 0.12, hd - 0.13), P(hw - 0.06, top + 0.12, hd - 0.13), P(hw - 0.06, top + 0.46, hd - 0.2), P(-hw + 0.06, top + 0.46, hd - 0.2)], F.N(0, 0.2, 1), [0.82, 0.88, 0.92], GLOSS, null, true);
      // the flat-top, left: black steel with a splash rim, eight patties browning on it
      const gx0 = -hw + 0.12, gx1 = -hw + 0.12 + Math.min(1.1, w * 0.32), gz0 = back, gz1 = back + 0.5;
      pbox(gx0, gx1, top, top + 0.03, gz0, gz1, '#1c1d20', 1, null, METAL);
      pbox(gx0, gx1, top + 0.03, top + 0.11, gz0 - 0.01, gz0 + 0.01, '#8a9096', 1, null, METAL);
      for (let i = 0; i < 8; i++) {
        const [pu, pv] = P(gx0 + 0.13 + (i % 4) * (gx1 - gx0 - 0.2) / 3, 0, gz0 + 0.14 + Math.floor(i / 4) * 0.22);
        K.lathe(pu, pv, [[0, top + 0.03], [0.055, top + 0.03], [0.058, top + 0.042], [0.05, top + 0.05], [0, top + 0.052]], i % 3 ? '#4a2a18' : '#5a3420', 1, 10, SATIN);
        if (i % 2) K.lathe(pu, pv, [[0, top + 0.052], [0.05, top + 0.052], [0.05, top + 0.055], [0, top + 0.056]], '#e8b830', 1.05, 4, SATIN);
      }
      // the roller grill, middle: steel rollers under a lamp hood, a frank on every other one
      const rx0 = gx1 + 0.15, rx1 = rx0 + Math.min(0.75, w * 0.22);
      pbox(rx0, rx1, top, top + 0.06, gz0, gz0 + 0.42, '#7a8086', 1, null, METAL);
      for (let i = 0; i < 9; i++) {
        const zz = gz0 + 0.05 + i * 0.04;
        K.rounded(...F.alongX(), rx0 + 0.02, rx1 - 0.02, zz - 0.012, zz + 0.012, top + 0.06, top + 0.084, 0.011, '#c4cad0', 1.08, METAL);
        if (i % 2 === 0) K.rounded(...F.alongX(), rx0 + 0.05, rx1 - 0.05, zz - 0.014, zz + 0.014, top + 0.082, top + 0.11, 0.013, i % 4 ? '#9a3c1c' : '#a8441e', 1.05, GLOSS);
      }
      pbox(rx0 - 0.02, rx1 + 0.02, top + 0.38, top + 0.42, gz0 - 0.02, gz0 + 0.46, '#2a2c30', 1, null, METAL);
      for (const s of [rx0, rx1]) pbox(s - 0.012, s + 0.012, top + 0.06, top + 0.38, gz0, gz0 + 0.024, CHROME, 1.05, null, METAL);
      if (lamp) pbox(rx0 + 0.04, rx1 - 0.04, top + 0.37, top + 0.38, gz0 + 0.04, gz0 + 0.4, '#ffb070', 1.9, null, LAMP);
      // the bun warmer: a steel drawer box with a glass lid, buns showing
      const bx0 = rx1 + 0.12, bx1 = bx0 + 0.42;
      if (bx1 < hw - 0.5) {
        pbox(bx0, bx1, top, top + 0.22, gz0, gz0 + 0.36, '#b4bac0', 1.05, null, METAL);
        for (let i = 0; i < 6; i++) { const [uu, vv] = P(bx0 + 0.08 + (i % 3) * 0.13, 0, gz0 + 0.1 + Math.floor(i / 3) * 0.15); K.ball(uu, vv, top + 0.235, 0.045, '#d9a05c', 1, 8, SATIN); }
      }
      // the pumps, the boats and the cups along the front of the worktop, where the customer reaches
      for (const [x, hex] of [[hw - 0.95, '#e8c020'], [hw - 0.8, '#c8281e'], [hw - 0.65, '#4a8a2a']]) {
        const [uu, vv] = P(x, 0, hd - 0.32);
        K.lathe(uu, vv, [[0, top], [0.05, top], [0.05, top + 0.2], [0.03, top + 0.22], [0.012, top + 0.22], [0.012, top + 0.27], [0, top + 0.27]], hex, 1.05, 10, GLOSS);
        pbox(x - 0.008, x + 0.008, top + 0.25, top + 0.262, hd - 0.32, hd - 0.24, '#1a1a1a', 1, null, GLOSS);
      }
      for (let i = 0; i < 5; i++) pbox(hw - 0.48, hw - 0.3, top + i * 0.016, top + i * 0.016 + 0.012, hd - 0.4 + i * 0.003, hd - 0.28 + i * 0.003, i % 2 ? '#e8e2cc' : '#d8d0b4', 1, null, MATTE);
      const [cu, cv] = P(hw - 0.15, 0, hd - 0.34);
      K.lathe(cu, cv, [[0, top], [0.045, top], [0.05, top + 0.32], [0, top + 0.32]], '#efe8d8', 1.02, 10, MATTE);
      // the beer tower at the far end of the cook's side, two taps and a drip tray
      const tx = hw - 0.4, [tu, tv] = P(tx, 0, back + 0.15);
      K.lathe(tu, tv, [[0.06, top], [0.05, top + 0.04], [0.04, top + 0.42], [0.06, top + 0.44], [0, top + 0.46]], CHROME, 1.1, 12, METAL);
      for (const s of [-1, 1]) {
        pbox(tx + s * 0.05 - 0.01, tx + s * 0.05 + 0.01, top + 0.3, top + 0.33, back + 0.15, back + 0.26, CHROME, 1.1, null, METAL);
        pbox(tx + s * 0.05 - 0.012, tx + s * 0.05 + 0.012, top + 0.33, top + 0.47, back + 0.23, back + 0.26, s < 0 ? '#c8281e' : ACCENT, 1.05, null, GLOSS);
      }
      pbox(tx - 0.14, tx + 0.14, top, top + 0.02, back + 0.18, back + 0.32, '#3a3d42', 1, null, METAL);
      return true;
    }
    case 'smokebooth': {
      // a tobacco booth: a little kiosk in the venue's frame colour, a glass case for a counter with the packs laid out
      // in it, shelves of cartons up the back wall, a striped awning over the window and a lit band lettered with the
      // row's `label`. Nobody's inside: the packs drop through a chute at the side, and the slot takes the money.
      const sill = 1.0, win = h - 0.62, awn = h - 0.42, side = 0.1, wood = { t: 'roomWood', c: '#5a3a24' };
      pbox(-hw, hw, 0, 0.08, -hd, hd, '#151618', 1, null, MATTE);
      // the shell: the back, the two sides, the roof
      pbox(-hw, hw, 0.08, h - 0.08, -hd, -hd + side, FRAME, 1, null, SATIN);
      for (const s of [-1, 1]) pbox(s < 0 ? -hw : hw - side, s < 0 ? -hw + side : hw, 0.08, h - 0.08, -hd, hd - 0.02, FRAME, 1, null, SATIN);
      pbox(-hw - 0.06, hw + 0.06, h - 0.1, h, -hd - 0.04, hd + 0.04, '#1c1a18', 1, null, SATIN);
      // the counter: a panelled base and the glass case on it, the packs in rows inside
      pbox(-hw + side, hw - side, 0.08, sill - 0.3, hd - 0.12, hd - 0.02, '#6a4a30', 1, wood, SATIN);
      pbox(-hw + side, hw - side, sill - 0.3, sill - 0.27, hd - 0.5, hd, ACCENT, 1.05, null, METAL);
      pbox(-hw + side, hw - side, sill - 0.27, sill - 0.26, hd - 0.48, hd - 0.04, lamp ? '#f4ecd8' : '#5a564c', lamp ? 1.35 : 1, null, lamp ? GLOW : MATTE);
      const PACK = ['#c8281e', '#f2efe6', '#1f4a8a', '#e8c020', '#2a7a4a', '#1a1a1a', '#d8a050', '#8a1a3a'];
      for (let r = 0; r < 3; r++) for (let c = 0; c < Math.floor((w - 2 * side - 0.1) / 0.11); c++) {
        const x = -hw + side + 0.08 + c * 0.11, zz = hd - 0.42 + r * 0.13;
        pbox(x, x + 0.06, sill - 0.26, sill - 0.17, zz, zz + 0.022, PACK[(r * 3 + c) % PACK.length], 1.05, null, GLOSS);
      }
      K.quad(K.glass, [P(-hw + side, sill - 0.26, hd - 0.02), P(hw - side, sill - 0.26, hd - 0.02), P(hw - side, sill, hd - 0.02), P(-hw + side, sill, hd - 0.02)], F.N(0, 0, 1), [0.84, 0.9, 0.94], GLOSS, null, true);
      K.quad(K.glass, [P(-hw + side, sill, hd - 0.02), P(hw - side, sill, hd - 0.02), P(hw - side, sill, hd - 0.5), P(-hw + side, sill, hd - 0.5)], F.N(0, 1, 0), [0.84, 0.9, 0.94], GLOSS, null, true);
      pbox(-hw + side, hw - side, sill, sill + 0.03, hd - 0.5, hd, '#c8ccd0', 1.05, null, METAL);
      // the back wall's shelves of cartons, and a lamp over them
      for (let r = 0; r < 4; r++) {
        const y = sill + 0.1 + r * (win - sill - 0.15) / 4;
        pbox(-hw + side, hw - side, y - 0.02, y, -hd + side, -hd + side + 0.3, '#3a2a1e', 1, null, SATIN);
        for (let x = -hw + side + 0.04; x < hw - side - 0.2; x += 0.2) pbox(x, x + 0.17, y, y + 0.09, -hd + side + 0.04, -hd + side + 0.26, PACK[Math.round((x + hw) * 7 + r) % PACK.length], 1.02, null, SATIN);
      }
      if (lamp) pbox(-hw + side + 0.1, hw - side - 0.1, win - 0.03, win - 0.01, -hd + side, -hd + side + 0.3, '#fff0d0', 1.8, null, LAMP);
      // the window's head, and the awning: striped, leaning out over the counter
      pbox(-hw, hw, win, h - 0.1, hd - 0.12, hd - 0.02, FRAME, 1, null, SATIN);
      const stripes = Math.max(6, Math.round(w / 0.22));
      for (let i = 0; i < stripes; i++) {
        const x0 = -hw - 0.04 + i * (w + 0.08) / stripes, x1 = x0 + (w + 0.08) / stripes;
        K.quad(K.solid, [P(x0, awn, hd), P(x1, awn, hd), P(x1, awn - 0.32, hd + 0.42), P(x0, awn - 0.32, hd + 0.42)], F.N(0, 0.8, 0.6), K.C(i % 2 ? '#efe6d2' : '#b8261e', 1), MATTE, null, true);
      }
      // the lit band over the awning
      pbox(-hw + 0.04, hw - 0.04, h - 0.4, h - 0.12, hd - 0.02, hd + 0.01, ST ? '#0c0c10' : lamp ? '#ffe9b8' : '#3a3628', ST ? 1 : lamp ? 1.45 : 1, null, lamp && !ST ? GLOW : MATTE);
      if (!ST) lettering(K, F, p.label || 'Tobacco', 0, h - 0.26, hd + 0.014, fit(p.label || 'Tobacco', w - 0.3, 0.18), '#3a1c10', 0);
      // the money slot and the chute at the right side, where the packs come out
      pbox(hw - side - 0.3, hw - side - 0.1, sill + 0.03, sill + 0.05, hd - 0.1, hd + 0.02, '#a4aab0', 1.05, null, METAL);
      pbox(hw, hw + 0.06, 0.7, 0.95, hd - 0.4, hd - 0.12, '#2a2c30', 1, null, METAL);
      pbox(hw + 0.06, hw + 0.07, 0.72, 0.8, hd - 0.38, hd - 0.14, '#0a0b0c', 1, null, MATTE);
      return true;
    }
    case 'bronze': drawBronze(K, F, p); return true;
    case 'plaque': {
      // a cast plaque on a wall: a bronze plate with a raised border, a screw at each corner, up to two lines cut in it
      // (`look.inscription`), and `look.tag` 'plate' a smaller, newer steel plate under it that somebody else put up
      const oy = (p.mount ?? HUNG_AT + h / 2) - h / 2, bx = (a, b, c, e, ...q) => pbox(a, b, c + oy, e + oy, ...q), steel = p.tag === 'plate', y0 = steel ? h * 0.3 : 0, B = '#7a5430', cut = (Array.isArray(p.inscription) ? p.inscription : []).filter(Boolean);
      bx(-hw, hw, y0, h, -hd, 0, B, 1, null, METAL);
      for (const [a, b, c, e] of [[-hw, hw, h - 0.03, h], [-hw, hw, y0, y0 + 0.03], [-hw, -hw + 0.03, y0, h], [hw - 0.03, hw, y0, h]]) bx(a, b, c, e, 0, 0.014, B, 1.35, null, METAL);
      for (const sx of [-1, 1]) for (const y of [y0 + 0.06, h - 0.06]) { const [u, v] = P(sx * (hw - 0.06), 0, 0.004); K.ball(u, v, y + oy, 0.011, '#d8b070', 1.1, 8, METAL); }
      cut.forEach((t, i) => { const H = h - y0, sz = fit(t, w - 0.2, H * (i ? 0.13 : 0.2)); lettering(K, F, t, 0, oy + y0 + H * (cut.length > 1 ? (i ? 0.32 : 0.66) : 0.5), 0.004, sz, '#f0cf8a', 0); });
      if (steel) {
        bx(-hw * 0.62, hw * 0.62, 0, h * 0.22, -hd, -0.004, '#aab0b6', 1.08, null, METAL);
        for (let r = 0; r < 3; r++) bx(-hw * 0.5, hw * (r === 2 ? 0.1 : 0.5), h * 0.165 - r * h * 0.05, h * 0.165 - r * h * 0.05 + 0.007, -0.004, -0.002, '#4a5058', 1, null, MATTE);
      }
      return true;
    }
    case 'scoreboard': {
      // an old painted scoreboard on steel legs: nine innings across and two sides down, the runs, hits and errors at
      // the end, a lamp for every ball, strike and out along the foot, and a clock in the middle of its head
      const y0 = h * 0.42, green = '#1f3a2c', chalk = '#efe8d2', z = hd, leg = '#4a5058', fz = z + 0.012;
      for (const x of [-hw + 0.25, -hw * 0.36, hw * 0.36, hw - 0.25]) pbox(x - 0.05, x + 0.05, 0, y0, -hd, -hd + 0.1, leg, 1, null, METAL);
      for (const s of [-1, 1]) { const a = s * hw * 0.36, b = s * (hw - 0.25); K.quad(K.solid, [P(a, 0.15, -hd + 0.05), P(a, 0.23, -hd + 0.05), P(b, y0, -hd + 0.05), P(b, y0 - 0.08, -hd + 0.05)], F.N(0, 0, 1), K.C(leg, 0.9), METAL); }
      pbox(-hw, hw, y0, h, -hd, z, green, 1, null, SATIN);
      for (const [a, b, c, e] of [[-hw, hw, h - 0.05, h], [-hw, hw, y0, y0 + 0.05], [-hw, -hw + 0.05, y0, h], [hw - 0.05, hw, y0, h]]) pbox(a, b, c, e, z, z + 0.02, chalk, 0.9, null, SATIN);
      const H = h - y0, rowH = H * 0.2, gx1 = hw - w * 0.24, cw = (gx1 + hw - 0.12) / 12, col = (i) => gx1 - (i + 0.5) * cw;
      for (let i = 0; i < 12; i++) {
        const x = col(i), txt = i < 9 ? String(i + 1) : 'RHE'[i - 9];
        lettering(K, F, txt, x, y0 + H * 0.72, fz, H * 0.06, chalk, 0);
        for (let r = 0; r < 2; r++) {
          const y = y0 + H * 0.26 + r * rowH;
          pbox(x - cw * 0.42, x + cw * 0.42, y, y + rowH * 0.82, z, z + 0.008, '#12241b', 1, null, MATTE);
          const n = i < 9 ? (i < 6 ? [0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 0, 1][i * 2 + r] : null) : [[3, 1], [7, 5], [0, 1]][i - 9][r];
          if (n !== null) lettering(K, F, String(n), x, y + rowH * 0.41, fz, rowH * 0.5, i < 9 ? chalk : '#f0c860', 0);
        }
      }
      for (let r = 0; r < 2; r++) lettering(K, F, r ? 'Visitors' : 'Home', hw - w * 0.12, y0 + H * 0.26 + r * rowH + rowH * 0.41, fz, fit(r ? 'Visitors' : 'Home', w * 0.2, rowH * 0.42), chalk, 0);
      // the lamps: three greens for balls, two reds for strikes, two for outs, most of them out
      let lx = hw - 0.4;
      for (const [word, n, hex, on] of [['Ball', 3, '#58d070', 1], ['Strike', 2, '#f04a30', 2], ['Out', 2, '#f04a30', 0]]) {
        const wl = legendWidth(word.toUpperCase(), H * 0.07);
        lettering(K, F, word, lx - wl / 2, y0 + H * 0.14, fz, H * 0.07, chalk, 0);
        for (let i = 0; i < n; i++) { const x = lx - wl - 0.16 - i * 0.2, [u, v] = P(x, 0, z + 0.02); K.ball(u, v, y0 + H * 0.14, 0.055, lamp && i < on ? hex : '#3a2a26', lamp && i < on ? 1.8 : 1, 10, lamp && i < on ? LAMP : GLOSS); }
        lx -= wl + 0.4 + n * 0.2;
      }
      // the clock, stopped, its hands past the numbers
      const cy = h - H * 0.13, R = H * 0.1, ring = 20;
      for (const [r0, zz, hex] of [[R * 1.12, 0.006, '#4a5058'], [R, 0.012, chalk]]) for (let i = 0; i < ring; i++) {
        const a = i / ring * Math.PI * 2, b = (i + 1) / ring * Math.PI * 2;
        K.quad(K.solid, [P(0, cy, z + zz), P(Math.cos(a) * r0, cy + Math.sin(a) * r0, z + zz), P(Math.cos(b) * r0, cy + Math.sin(b) * r0, z + zz), P(0, cy, z + zz)], F.N(0, 0, 1), K.C(hex, 1), SATIN);
      }
      for (const [a, l, t] of [[2.2, 0.9, 0.012], [0.7, 0.6, 0.018]]) { const dx = Math.cos(a) * R * l, dy = Math.sin(a) * R * l, nx = -Math.sin(a) * t, ny = Math.cos(a) * t; K.quad(K.solid, [P(-nx, cy - ny, z + 0.018), P(dx - nx, cy + dy - ny, z + 0.018), P(dx + nx, cy + dy + ny, z + 0.018), P(nx, cy + ny, z + 0.018)], F.N(0, 0, 1), K.C('#16181b', 1), MATTE); }
      return true;
    }
    case 'cooler': {
      // a dugout's water cooler: an orange drum with a white lid and a tap on a timber stand, a stack of paper cups
      const [u, v] = P(0, 0, 0), t = h - 0.62;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pbox(sx * (hw - 0.05) - 0.025, sx * (hw - 0.05) + 0.025, 0, t - 0.04, sz * (hd - 0.05) - 0.025, sz * (hd - 0.05) + 0.025, '#6a4a30', 1, { t: 'roomWood', c: '#6a4a30' }, SATIN);
      pbox(-hw, hw, t - 0.04, t, -hd, hd, '#6a4a30', 1.05, { t: 'roomWood', c: '#6a4a30' }, SATIN);
      K.lathe(u, v, [[0, t], [0.17, t], [0.185, t + 0.03], [0.19, t + 0.46], [0.18, t + 0.48], [0, t + 0.48]], '#e8691e', 1.05, 24, SATIN);
      K.lathe(u, v, [[0.2, t + 0.45], [0.2, t + 0.52], [0.17, t + 0.56], [0, t + 0.57]], '#f2efe6', 1.05, 24, SATIN);
      pbox(-0.02, 0.02, t + 0.06, t + 0.1, 0.17, 0.24, '#f2efe6', 1, null, GLOSS);
      pbox(-0.012, 0.012, t + 0.1, t + 0.13, 0.2, 0.235, '#c8281e', 1.05, null, GLOSS);
      const [cu, cv] = P(hw - 0.07, 0, hd - 0.07);
      K.lathe(cu, cv, [[0, t], [0.03, t], [0.036, t + 0.22], [0, t + 0.22]], '#f6f2e6', 1.03, 12, MATTE);
      return true;
    }
    case 'gridseats': {
      // a row of stadium seats, one every 0.62 m (room-layout.js seats them as a bench's): slatted timber in the venue's
      // seat colour (`look.seat`, green if it says nothing), the backs raked, cast-iron arms between them on legs bolted to the step, and a
      // number plate on each back
      const n = Math.max(1, Math.round(w / 0.62)), pitch = w / n, hex = hx(p.seat, '#2f5a3c'), iron = '#23262a', sy = 0.44, back = -hd + 0.06;
      const paint = { t: 'roomWood', c: hex };
      for (let i = 0; i <= n; i++) {
        const x = -hw + i * pitch;
        pbox(x - 0.02, x + 0.02, 0, 0.62, back + 0.05, back + 0.11, iron, 1, null, METAL);
        pbox(x - 0.05, x + 0.05, 0, 0.02, back, back + 0.34, iron, 1, null, METAL);
        pbox(x - 0.018, x + 0.018, 0.3, 0.34, back + 0.08, back + 0.36, iron, 1.05, null, METAL);
        K.rounded(...F.alongZ(), back + 0.06, hd - 0.06, x - 0.026, x + 0.026, 0.62, 0.655, 0.014, iron, 1.15, METAL);
        pbox(x - 0.016, x + 0.016, 0.34, 0.62, hd - 0.16, hd - 0.12, iron, 1, null, METAL);
      }
      for (let i = 0; i < n; i++) {
        const x0 = -hw + i * pitch + 0.035, x1 = -hw + (i + 1) * pitch - 0.035, xm = (x0 + x1) / 2, worn = 0.94 + ((i * 7) % 5) * 0.03;
        for (let s = 0; s < 4; s++) { const z = back + 0.12 + s * 0.095; pbox(x0, x1, sy - 0.02 - (s === 0 ? 0.012 : 0), sy - (s === 0 ? 0.012 : 0), z, z + 0.082, hex, worn, paint, SATIN); }
        for (let s = 0; s < 4; s++) { const y = 0.52 + s * 0.095, z = back + 0.09 - s * 0.018; pbox(x0, x1, y, y + 0.082, z - 0.018, z, hex, worn, paint, SATIN); }
        pbox(xm - 0.035, xm + 0.035, 0.835, 0.865, back + 0.0365, back + 0.0405, ACCENT, 1.05, null, METAL);
        // the number on the back of the next row's view of it, behind
        pbox(xm - 0.04, xm + 0.04, 0.72, 0.77, back + 0.006, back + 0.012, '#efe8d8', 1, null, SATIN);
      }
      return true;
    }
    case 'releasehatch': {
      // the hatch you're served at in a pound (docs: plugins/towing): a steel frame let into the hut's wall, a roller
      // shutter not all the way up, a lit opening with bars and somebody's counter behind it, a sill to sign on, a bell
      // push and the card of fees, under a lamp in a cage. Its back is on the wall at z = -d / 2.
      const zb = -p.d / 2, f = zb + 0.06, y0 = 1.04, y1 = Math.min(h - 0.35, 1.92), x0 = -hw + 0.06, x1 = hw - 0.42, lit = K.lampOn !== false;
      pbox(x0 - 0.06, x1 + 0.06, y0 - 0.07, y0, zb, f, '#3a5c84', 1, null, SATIN);
      for (const [a, b] of [[x0 - 0.06, x0], [x1, x1 + 0.06]]) pbox(a, b, y0, y1 + 0.2, zb, f, '#3a5c84', 1, null, SATIN);
      pbox(x0 - 0.08, x1 + 0.08, y1 + 0.06, y1 + 0.26, zb, f + 0.07, '#8e9498', 1, null, METAL);                       // the shutter's box
      for (let i = 0; i < 4; i++) pbox(x0, x1, y1 + 0.06 - (i + 1) * 0.05, y1 + 0.054 - i * 0.05, zb + 0.02, zb + 0.034, '#a8aeb0', i % 2 ? 0.94 : 1, null, METAL);
      const top = y1 - 0.14;
      pbox(x0, x1, y0, top, zb, zb + 0.004, lit ? '#ffdc9c' : '#5a5648', lit ? 1.1 : 0.8, null, lit ? MAT.EMISSIVE : MATTE);           // the office behind, lit
      pbox(x0 + 0.05, x0 + 0.3, y0, y0 + 0.3, zb + 0.004, zb + 0.008, '#5a4c3c', 1, null, MATTE);                       // files on the desk in there
      pbox(x1 - 0.3, x1 - 0.12, y0, y0 + 0.44, zb + 0.004, zb + 0.008, '#3c4246', 1, null, MATTE);
      for (let i = 1; i < 6; i++) { const x = x0 + (x1 - x0) * i / 6; pbox(x - 0.008, x + 0.008, y0, top, zb + 0.036, zb + 0.052, '#3e464c', 1, null, METAL); }
      pbox(x0 - 0.1, x1 + 0.1, y0 - 0.1, y0 - 0.06, zb, p.d / 2, '#b4b9bd', 1, null, METAL);                             // the sill
      for (const x of [x0 + 0.05, x1 - 0.05]) pbox(x - 0.015, x + 0.015, y0 - 0.3, y0 - 0.1, zb, zb + 0.16, '#6a7278', 1, null, METAL);
      pbox(x0 + 0.1, x0 + 0.3, y0 - 0.06, y0 - 0.052, 0, 0.13, '#f0ece0', 1, null, MATTE);                               // a form to sign
      const cx = hw - 0.18;
      pbox(cx - 0.15, cx + 0.15, 1.36, 1.86, zb, zb + 0.012, '#e8e4d4', 1, null, SATIN);                                // the card of fees
      pbox(cx - 0.15, cx + 0.15, 1.76, 1.86, zb + 0.012, zb + 0.014, '#a8302a', 1, null, SATIN);
      lettering(K, F, 'FEES', cx, 1.81, zb + 0.016, 0.055, '#f6f0e0', 0);
      for (let i = 0; i < 5; i++) { pbox(cx - 0.12, cx + 0.02 - (i % 3) * 0.02, 1.69 - i * 0.062, 1.705 - i * 0.062, zb + 0.012, zb + 0.014, '#4a4c4a', 1, null, MATTE); pbox(cx + 0.06, cx + 0.12, 1.69 - i * 0.062, 1.705 - i * 0.062, zb + 0.012, zb + 0.014, '#4a4c4a', 1, null, MATTE); }
      pbox(cx - 0.045, cx + 0.045, 1.12, 1.26, zb, zb + 0.03, '#54595e', 1, null, SATIN);                               // the bell
      pbox(cx - 0.02, cx + 0.02, 1.17, 1.21, zb + 0.03, zb + 0.042, '#c8382c', lit ? 1.3 : 1, null, lit ? MAT.EMISSIVE : GLOSS);
      return true;
    }
    case 'ropeline': {
      // a rope across a place nobody's to go: steel stakes in poured feet, two ropes sagging between them with a rag
      // tied on every other bay, and a board wired to the middle bay lettered with the row's `label`
      const n = Math.max(2, Math.round(w / 1.6)), rope = '#c9b78c', top = Math.min(h, 1.0);
      for (let i = 0; i <= n; i++) {
        const x = -hw + i * w / n, [u, v] = P(x, 0, 0);
        K.lathe(u, v, [[0, 0], [0.13, 0], [0.12, 0.06], [0.03, 0.09], [0, 0.09]], '#8a8880', 1, 12, MATTE);
        K.lathe(u, v, [[0, 0.08], [0.018, 0.08], [0.018, top], [0, top + 0.01]], '#6a4a3a', 1, 8, METAL);
      }
      for (const [y, sag] of [[top - 0.05, 0.11], [top * 0.55, 0.13]]) for (let i = 0; i < n; i++) {
        const x0 = -hw + i * w / n, dx = w / n, at = (k) => [x0 + dx * k, y - sag * 4 * k * (1 - k)];
        for (let s = 0; s < 6; s++) {
          const [ax, ay] = at(s / 6), [bx, by] = at((s + 1) / 6);
          for (const [q, r, nn] of [[0.012, 0, F.N(0, 0, 1)], [-0.012, 0, F.N(0, 0, -1)]]) {
            const ps = [P(ax, ay - 0.012, q), P(bx, by - 0.012, q), P(bx, by + 0.012, q), P(ax, ay + 0.012, q)];
            K.quad(K.solid, q > 0 ? ps : [ps[1], ps[0], ps[3], ps[2]], nn, K.C(rope, 1), MATTE);
          }
          K.quad(K.solid, [P(ax, ay + 0.012, -0.012), P(ax, ay + 0.012, 0.012), P(bx, by + 0.012, 0.012), P(bx, by + 0.012, -0.012)], F.N(0, 1, 0), K.C(rope, 1.08), MATTE);
        }
        if (i % 2 === 0) { const [mx, my] = at(0.3); pbox(mx - 0.02, mx + 0.03, my - 0.2, my + 0.01, 0.013, 0.02, '#b8261e', 1, null, MATTE); }
      }
      if (p.label) {
        const bw = Math.min(1.5, w / n * 0.9), m = Math.floor(n / 2), xm = -hw + (m + 0.5) * w / n, y0 = top * 0.42, y1 = top * 0.82;
        pbox(xm - bw / 2, xm + bw / 2, y0, y1, 0.02, 0.035, '#e8e0cc', 1, null, SATIN);
        pbox(xm - bw / 2 + 0.03, xm + bw / 2 - 0.03, y0 + 0.03, y1 - 0.03, 0.035, 0.037, '#a8201e', 1, null, SATIN);
        lettering(K, F, p.label, xm, (y0 + y1) / 2, 0.039, fit(p.label, bw - 0.16, 0.13), '#f3ead6', 0);
      }
      return true;
    }
    case 'batrack': {
      // a dugout's rack: a timber frame with a bat stood in every slot, knob up, a shelf of helmets over them and a
      // bucket of balls at the end
      const wood = { t: 'roomWood', c: '#6a4a30' }, slot = 0.115, bw = w - 0.5, n = Math.max(4, Math.floor(bw / slot)), z = 0.02, BAT = ['#c99a5a', '#b8824a', '#2a2420', '#d8b070', '#7a4a2a'];
      pbox(-hw, hw - 0.42, 0, 0.1, -hd, hd, '#6a4a30', 1, wood, SATIN);
      for (const s of [-hw, hw - 0.46]) pbox(s, s + 0.04, 0.1, h, -hd, hd, '#6a4a30', 1, wood, SATIN);
      pbox(-hw + 0.04, hw - 0.46, 0.66, 0.7, -hd, hd - 0.04, '#6a4a30', 1, wood, SATIN);
      pbox(-hw, hw - 0.42, h - 0.42, h - 0.38, -hd, hd, '#6a4a30', 1, wood, SATIN);
      pbox(-hw + 0.04, hw - 0.46, 0.1, h, -hd, -hd + 0.02, '#4a3424', 1, wood, SATIN);
      for (let i = 0; i < n; i++) {
        if (i % 7 === 5) continue;   // one's out at the plate
        const [u, v] = P(-hw + 0.1 + i * slot, 0, z), hex = BAT[(i * 3) % BAT.length];
        K.lathe(u, v, [[0, 0.1], [0.026, 0.102], [0.033, 0.14], [0.033, 0.4], [0.026, 0.58], [0.0145, 0.76], [0.0125, 0.9], [0.0125, 0.93], [0.022, 0.945], [0.02, 0.965], [0, 0.967]], hex, 1.05, 10, GLOSS);
        K.lathe(u, v, [[0.0135, 0.78], [0.0135, 0.91], [0.013, 0.912]], i % 2 ? '#1a1a1c' : '#efe8d8', 1, 8, MATTE);
      }
      for (let i = 0; i < Math.floor((w - 0.6) / 0.27); i++) {
        const x = -hw + 0.2 + i * 0.27, y = h - 0.38, hex = i % 3 === 1 ? '#8a1e1c' : '#1e3a5c', [u, v] = P(x, 0, -0.01);
        K.lathe(u, v, [[0.118, y], [0.122, y + 0.05], [0.112, y + 0.11], [0.075, y + 0.16], [0, y + 0.18]], hex, 1.1, 14, GLOSS);
        pbox(x - 0.085, x + 0.085, y + 0.035, y + 0.05, 0.09, 0.19, hex, 1.02, null, GLOSS);
      }
      const [bu, bv] = P(hw - 0.2, 0, 0);
      K.lathe(bu, bv, [[0, 0.02], [0.13, 0.02], [0.16, 0.34], [0.165, 0.35], [0.15, 0.35], [0.14, 0.27], [0, 0.27]], '#e8e4d8', 1, 16, SATIN);
      for (let i = 0; i < 9; i++) { const a = i * 2.4, r = i < 2 ? 0.02 + i * 0.03 : 0.085, [u, v] = P(hw - 0.2 + Math.cos(a) * r, 0, Math.sin(a) * r); K.ball(u, v, 0.3 + (i % 3) * 0.018, 0.037, '#f2ede0', 1, 8, SATIN); }
      return true;
    }
    case 'organ': {
      // a ballpark's electric organ: a walnut console on two slab ends, two manuals of keys stepped one over the other,
      // drawbars and stop tabs over them, a music desk with a sheet on it and a lamp, a pedalboard underneath, a swell
      // shoe, and a speaker with a slatted front at the side. The player sits at its front (+z)
      const wal = { t: 'roomWood', c: '#5a3420' }, kw = w - 0.5, x0 = -hw + 0.02, x1 = x0 + kw, top = 0.96;
      for (const x of [x0, x1 - 0.05]) pbox(x, x + 0.05, 0, top, -hd, hd - 0.12, '#5a3420', 1, wal, GLOSS);
      pbox(x0, x1, 0.62, 0.68, -hd, hd - 0.02, '#5a3420', 1.05, wal, GLOSS);
      pbox(x0, x1, 0.68, top, -hd, -hd + 0.2, '#5a3420', 1, wal, GLOSS);
      pbox(x0 - 0.02, x1 + 0.02, top, top + 0.03, -hd - 0.01, -hd + 0.26, '#4a2a1a', 1.08, wal, GLOSS);
      pbox(x0 + 0.06, x1 - 0.06, 0.1, 0.62, -hd, -hd + 0.03, '#4a2a1a', 1, wal, SATIN);
      const m0 = x0 + 0.1, m1 = x1 - 0.1, white = Math.floor((m1 - m0) / 0.0235);
      for (const [y, z] of [[0.7, hd - 0.2], [0.775, hd - 0.36]]) {
        pbox(m0 - 0.03, m1 + 0.03, y - 0.022, y, z - 0.02, z + 0.155, '#2a1810', 1, null, GLOSS);
        for (let i = 0; i < white; i++) {
          const x = m0 + i * 0.0235;
          pbox(x + 0.0008, x + 0.0227, y, y + 0.012, z, z + 0.14, '#f6f1e4', 1.04, null, GLOSS);
          if (![2, 6].includes(i % 7) && i < white - 1) pbox(x + 0.0165, x + 0.0305, y + 0.012, y + 0.023, z, z + 0.088, '#141214', 1, null, GLOSS);
        }
      }
      // the drawbars in their nines, brown, white and black, pulled out as he left them, and the tabs either side
      for (let i = 0; i < 18; i++) { const x = m0 + 0.12 + i * 0.03 + (i > 8 ? 0.06 : 0), out = 0.03 + ((i * 5) % 7) * 0.008; pbox(x, x + 0.018, 0.84, 0.856, -hd + 0.2, -hd + 0.2 + out, ['#6a4028', '#6a4028', '#f0ebdc', '#f0ebdc', '#1a181a', '#f0ebdc', '#1a181a', '#1a181a', '#f0ebdc'][i % 9], 1.05, null, GLOSS); }
      for (let i = 0; i < 6; i++) { const x = m1 - 0.3 + i * 0.045; pbox(x, x + 0.034, 0.83, 0.87, -hd + 0.2, -hd + 0.212, ['#c8281e', '#e8c23a', '#f0ebdc'][i % 3], 1.1, null, GLOSS); }
      // the desk, the one sheet on it, and a brass lamp over
      const c = (x0 + x1) / 2;
      pbox(c - 0.26, c + 0.26, top + 0.03, top + 0.3, -hd + 0.1, -hd + 0.115, '#4a2a1a', 1, wal, GLOSS);
      pbox(c - 0.11, c + 0.11, top + 0.05, top + 0.27, -hd + 0.115, -hd + 0.118, '#f2ecd8', 1.05, null, MATTE);
      for (let i = 0; i < 6; i++) pbox(c - 0.09, c + 0.09, top + 0.08 + i * 0.03, top + 0.083 + i * 0.03, -hd + 0.118, -hd + 0.119, '#5a554c', 1, null, MATTE);
      const [lu, lv] = P(c + 0.34, 0, -hd + 0.1);
      K.lathe(lu, lv, [[0, top + 0.03], [0.05, top + 0.03], [0.045, top + 0.045], [0.008, top + 0.05], [0.008, top + 0.34], [0, top + 0.34]], ACCENT, 1.05, 12, METAL);
      pbox(c + 0.16, c + 0.4, top + 0.34, top + 0.38, -hd + 0.07, -hd + 0.14, ACCENT, 1.05, null, METAL);
      if (lamp) pbox(c + 0.18, c + 0.38, top + 0.335, top + 0.34, -hd + 0.08, -hd + 0.13, '#ffe0a0', 1.9, null, LAMP);
      // the pedals and the swell shoe
      for (let i = 0; i < 13; i++) { const x = c - 0.36 + i * 0.058, sharp = [1, 3, 6, 8, 10].includes(i % 12); pbox(x, x + (sharp ? 0.026 : 0.04), 0.04, sharp ? 0.095 : 0.07, sharp ? -0.14 : -0.16, sharp ? 0.08 : 0.26, sharp ? '#1c1614' : '#a8794a', 1, sharp ? null : { t: 'roomWood', c: '#a8794a' }, SATIN); }
      pbox(c + 0.42, c + 0.52, 0.12, 0.15, -0.16, 0.1, '#2a2c30', 1, null, METAL);
      // the speaker, its slats and the cable out of the back of it
      const s0 = hw - 0.42;
      pbox(s0, hw, 0, 0.92, -hd, hd - 0.18, '#5a3420', 1, wal, GLOSS);
      pbox(s0 + 0.04, hw - 0.04, 0.52, 0.86, hd - 0.18, hd - 0.172, '#1a1210', 1, null, MATTE);
      pbox(s0 + 0.04, hw - 0.04, 0.08, 0.44, hd - 0.18, hd - 0.172, '#1a1210', 1, null, MATTE);
      for (let i = 0; i < 5; i++) for (const y of [0.55, 0.11]) pbox(s0 + 0.04, hw - 0.04, y + i * 0.065, y + i * 0.065 + 0.03, hd - 0.172, hd - 0.15, '#6a4028', 1, wal, SATIN);
      return true;
    }
    case 'commentary': {
      // a broadcast desk at the glass: a long top in grey laminate on steel frames, a monitor let into it at each place,
      // a lip microphone and a headset, a scorebook open between the two, a mixer with its lights, a stack of papers and
      // two paper cups. `z` is toward whoever sits at it
      const dtop = 0.74, steel = '#4a5058';
      pbox(-hw, hw, dtop - 0.045, dtop, -hd, hd, '#7c8288', 1, { t: 'roomSteel', c: '#8a9096' }, SATIN);
      pbox(-hw, hw, dtop - 0.06, dtop - 0.045, hd - 0.02, hd, ACCENT, 1.05, null, METAL);
      for (const x of [-hw + 0.08, 0, hw - 0.08]) for (const z of [-hd + 0.06, hd - 0.1]) pbox(x - 0.02, x + 0.02, 0, dtop - 0.045, z, z + 0.04, steel, 1, null, METAL);
      pbox(-hw + 0.04, hw - 0.04, 0.12, dtop - 0.08, -hd + 0.02, -hd + 0.035, '#3a3f46', 1, null, SATIN);
      const places = w > 3.4 ? [-w / 3, 0, w / 3] : [-w / 4, w / 4];
      places.forEach((x, i) => {
        // the monitor, leaned back in its hood, the field's green on it when the lamps are up
        pbox(x - 0.27, x + 0.27, dtop, dtop + 0.3, -hd + 0.06, -hd + 0.12, '#16181b', 1, null, SATIN);
        pbox(x - 0.245, x + 0.245, dtop + 0.03, dtop + 0.28, -hd + 0.12, -hd + 0.123, lamp ? '#2f6a44' : '#101418', lamp ? 1.35 : 1, null, lamp ? GLOW : GLOSS);
        if (lamp) { pbox(x - 0.09, x + 0.09, dtop + 0.07, dtop + 0.15, -hd + 0.123, -hd + 0.125, '#b8824a', 1.35, null, GLOW); pbox(x - 0.245, x - 0.06, dtop + 0.235, dtop + 0.28, -hd + 0.123, -hd + 0.125, '#f2ecd8', 1.5, null, GLOW); }
        // the microphone on its stand, a coloured ring on the foam
        const mx = x + (i % 2 ? 0.36 : -0.36), [mu, mv] = P(mx, 0, -0.02);
        K.lathe(mu, mv, [[0, dtop], [0.075, dtop], [0.07, dtop + 0.02], [0.01, dtop + 0.026], [0.01, dtop + 0.24], [0, dtop + 0.24]], '#1c1e22', 1.05, 14, METAL);
        K.ball(mu, mv, dtop + 0.285, 0.045, '#141416', 1, 12, MATTE);
        K.lathe(mu, mv, [[0.024, dtop + 0.238], [0.03, dtop + 0.246], [0.024, dtop + 0.254]], i % 2 ? '#c8281e' : ACCENT, 1.1, 12, GLOSS);
        // a headset laid down
        const hxm = x + (i % 2 ? -0.12 : 0.14);
        for (const s of [-0.07, 0.07]) { const [u, v] = P(hxm + s, 0, hd - 0.18); K.lathe(u, v, [[0, dtop], [0.036, dtop], [0.038, dtop + 0.03], [0, dtop + 0.034]], '#22252a', 1.05, 12, SATIN); }
        pbox(hxm - 0.07, hxm + 0.07, dtop + 0.012, dtop + 0.022, hd - 0.27, hd - 0.255, '#3a3f46', 1.1, null, METAL);
      });
      // the scorebook, a pencil across it, and the cups
      const sb = places.length === 3 ? w / 6 : 0;
      pbox(sb - 0.24, sb - 0.004, dtop, dtop + 0.012, 0.0, 0.3, '#efe8d2', 1.03, null, MATTE);
      pbox(sb + 0.004, sb + 0.24, dtop, dtop + 0.012, 0.0, 0.3, '#f4edd8', 1.03, null, MATTE);
      for (let r = 0; r < 9; r++) for (const s of [-1, 1]) pbox(sb + s * 0.122 - 0.1, sb + s * 0.122 + 0.1, dtop + 0.012, dtop + 0.0126, 0.03 + r * 0.028, 0.0315 + r * 0.028, '#6a7a8a', 1, null, MATTE);
      pbox(sb + 0.03, sb + 0.17, dtop + 0.013, dtop + 0.02, 0.2, 0.208, '#e8b02a', 1.05, null, SATIN);
      for (const x of [sb - 0.34, hw - 0.18]) { const [u, v] = P(x, 0, hd - 0.14); K.lathe(u, v, [[0, dtop], [0.03, dtop], [0.04, dtop + 0.1], [0.036, dtop + 0.1], [0.034, dtop + 0.085], [0, dtop + 0.085]], '#efe8d8', 1, 12, MATTE); }
      // the mixer at the far end: a sloped panel of faders and small lights
      const q0 = -hw + 0.1;
      pbox(q0, q0 + 0.42, dtop, dtop + 0.05, -0.02, 0.28, '#1c1f24', 1, null, SATIN);
      for (let i = 0; i < 8; i++) {
        pbox(q0 + 0.03 + i * 0.048, q0 + 0.034 + i * 0.048, dtop + 0.05, dtop + 0.052, 0.06, 0.25, '#000000', 1, null, MATTE);
        const zf = 0.1 + ((i * 37) % 11) * 0.011; pbox(q0 + 0.022 + i * 0.048, q0 + 0.044 + i * 0.048, dtop + 0.05, dtop + 0.064, zf, zf + 0.022, i % 3 ? '#c8ccd0' : '#c8281e', 1.05, null, GLOSS);
        if (lamp) pbox(q0 + 0.026 + i * 0.048, q0 + 0.038 + i * 0.048, dtop + 0.05, dtop + 0.054, 0.012, 0.024, i % 4 === 1 ? '#ffb030' : '#50ff80', 1.6, null, LAMP);
      }
      return true;
    }
    case 'servery': {
      // a buffet: a long table in a pressed white cloth, silver dishes on stands with their lids back, a bed of ice with
      // shrimp on it, plates stacked at the end, and a gantry of heat lamps over the hot half
      const t = 0.82, cloth = '#f3efe6', silver = '#d8dde4', drop = 0.62;
      pbox(-hw, hw, t - 0.03, t, -hd, hd, cloth, 1.03, null, MATTE);
      const folds = Math.max(8, Math.round(w / 0.16));
      for (let i = 0; i < folds; i++) { const x = -hw + i * w / folds; pbox(x, x + w / folds, t - drop, t - 0.03, hd - 0.012 - (i % 2) * 0.012, hd - (i % 2) * 0.012, cloth, i % 2 ? 0.94 : 1.02, null, MATTE); }
      for (const s of [-1, 1]) pbox(s < 0 ? -hw : hw - 0.012, s < 0 ? -hw + 0.012 : hw, t - drop, t - 0.03, -hd, hd, cloth, 0.97, null, MATTE);
      for (const x of [-hw + 0.08, hw - 0.12]) for (const z of [-hd + 0.06, hd - 0.12]) pbox(x, x + 0.04, 0, t - 0.03, z, z + 0.04, '#5a5248', 1, null, SATIN);
      // the ice and the shrimp, at the left as you face it (+x)
      const ix0 = hw - 0.95, ix1 = hw - 0.12;
      pbox(ix0, ix1, t, t + 0.09, -0.24, 0.24, silver, 1.05, null, METAL);
      for (let i = 0; i < 26; i++) { const a = i * 2.399, r = Math.sqrt(i / 26), [u, v] = P((ix0 + ix1) / 2 + Math.cos(a) * r * 0.36, 0, Math.sin(a) * r * 0.18); K.ball(u, v, t + 0.09, 0.035 + (i % 3) * 0.008, '#dcecf4', 1.08, 6, GLOSS); }
      for (let i = 0; i < 12; i++) {
        const a = i * 2.399 + 1, r = Math.sqrt(i / 12) * 0.9, cx = (ix0 + ix1) / 2 + Math.cos(a) * r * 0.32, cz = Math.sin(a) * r * 0.15;
        for (let k = 0; k < 4; k++) { const b = a + k * 0.75, [u, v] = P(cx + Math.cos(b) * 0.026, 0, cz + Math.sin(b) * 0.026); K.ball(u, v, t + 0.135, 0.0125 - k * 0.0018, '#f08a5a', 1.08, 6, GLOSS); }
      }
      // the hot dishes: a silver tray on a stand each, a burner's glow under, sliders and franks in them
      const dishes = Math.max(2, Math.floor((w - 1.7) / 0.7));
      for (let i = 0; i < dishes; i++) {
        const cx = ix0 - 0.45 - i * 0.7, y = t + 0.16;
        for (const sx of [-0.24, 0.24]) pbox(cx + sx - 0.01, cx + sx + 0.01, t, y, -0.14, 0.14, silver, 1, null, METAL);
        pbox(cx - 0.28, cx + 0.28, y, y + 0.05, -0.19, 0.19, silver, 1.1, null, METAL);
        pbox(cx - 0.26, cx + 0.26, y + 0.05, y + 0.052, -0.17, 0.17, '#5a5e64', 1, null, METAL);
        if (lamp) pbox(cx - 0.03, cx + 0.03, t + 0.03, t + 0.06, -0.03, 0.03, '#ff9a40', 1.8, null, LAMP);
        // the lid, rolled back behind
        K.rounded(...F.alongX(), cx - 0.27, cx + 0.27, -0.3, -0.19, y + 0.04, y + 0.36, 0.05, silver, 1.12, METAL);
        if (i % 2 === 0) for (let k = 0; k < 8; k++) { const [u, v] = P(cx - 0.18 + (k % 4) * 0.12, 0, -0.08 + Math.floor(k / 4) * 0.15); K.lathe(u, v, [[0, y + 0.05], [0.045, y + 0.05], [0.046, y + 0.07], [0.05, y + 0.075], [0.04, y + 0.1], [0, y + 0.112]], '#d9a05c', 1.02, 10, SATIN); }
        else for (let k = 0; k < 5; k++) { const z = -0.13 + k * 0.065; K.rounded(...F.alongX(), cx - 0.13, cx + 0.13, z - 0.024, z + 0.024, y + 0.05, y + 0.09, 0.02, '#d9a05c', 1, SATIN); K.rounded(...F.alongX(), cx - 0.15, cx + 0.15, z - 0.012, z + 0.012, y + 0.078, y + 0.102, 0.011, '#a8441e', 1.05, GLOSS); }
      }
      // the lamps on their gantry over the dishes
      const g0 = -hw + 0.5, g1 = ix0 - 0.08, gy = Math.max(1.5, Math.min(h, 1.7));
      for (const x of [g0, g1]) pbox(x - 0.012, x + 0.012, t, gy, -hd + 0.05, -hd + 0.074, ACCENT, 1.1, null, METAL);
      pbox(g0, g1, gy - 0.025, gy, -hd + 0.05, -hd + 0.074, ACCENT, 1.1, null, METAL);
      for (let i = 0; i < dishes; i++) {
        const cx = ix0 - 0.45 - i * 0.7, [u, v] = P(cx, 0, -0.06);
        pbox(cx - 0.008, cx + 0.008, gy - 0.02, gy - 0.005, -hd + 0.07, -0.06, ACCENT, 1.1, null, METAL);
        K.lathe(u, v, [[0.012, gy], [0.02, gy - 0.1], [0.1, gy - 0.22], [0.105, gy - 0.23], [0.09, gy - 0.22]], ACCENT, 1.12, 14, METAL);
        if (lamp) K.ball(u, v, gy - 0.2, 0.04, '#ffb060', 1.9, 8, LAMP);
      }
      // the plates, and napkins folded on them
      for (const [x, k] of [[-hw + 0.24, 9], [-hw + 0.24, 0]]) { if (!k) continue; const [u, v] = P(x, 0, 0.02); for (let i = 0; i < k; i++) K.lathe(u, v, [[0, t + i * 0.011], [0.07, t + i * 0.011], [0.125, t + 0.014 + i * 0.011], [0.12, t + 0.017 + i * 0.011], [0.06, t + 0.004 + i * 0.011], [0, t + 0.004 + i * 0.011]], '#f8f8f4', 1.03, 20, GLOSS); }
      return true;
    }
    default: return false;
  }
}
