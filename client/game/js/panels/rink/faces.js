// A rink player's face, from the street figures' head generator.
//
// The head is actor-head.js's and the face is a layout from the baked atlas in actor-faces.js,
// tinted with the player's own skin and hair (docs/proposals/street-figure-heads.md). This picks
// which layout, which eyes and which haircut a body gets, the way `actorFace` does for a figure
// on the street, and works out the colours the head shader tints the layout with.
//
// ⚠ THE PICK COMES OFF THE NAME, NOT THE BODY. The director puts a player's name on whichever
// body is carrying his part, and the body's seed changes from game to game, so a face picked off
// the seed would change with it. Keyed on the name, Lindqvist has the same face every night, in
// the replay and on the live picture. An unnamed body (a spare skater, a linesman) uses its seed.
// ⚠ AND NO MAKEUP LAYOUTS FOR THE PLAYERS OR THE OFFICIALS. The booth calls every one of them "he";
// a medic can have any face. A player's layout leans to stubble and beards (a full beard half as
// likely again as a clean face, the way a dressing room looks by spring), and his lips are a
// little nearer his skin than the street's.
// ⚠ A PLAYER OR OFFICIAL HAS THE SCULPTED FACE, A MEDIC THE ATLAS'S. `paint` says so (gl/face-paint.js is a man's
// face, and a medic can be anybody). His head shape, weight and facial hair come off the name like everything else,
// and the facial hair follows the layout's beard, so a beard in the booth's playoff talk stays a beard.
import { FACE_LAYOUTS, actorFace, faceCell, faceHair, faceLip } from '../actor-faces.js';
import { SCULPT_HEADS } from '../actor-head.js';
import { FACIAL_CODE } from '../gl/face-paint.js';
import { hash } from './util.js';
import { SHOTS, hitKick } from './rig.js';

const PLAIN = FACE_LAYOUTS.map((L, i) => (L.makeup ? -1 : i)).filter((i) => i >= 0);
const PLAIN_W = PLAIN.map((i) => 1 + 0.25 * FACE_LAYOUTS[i].beard), PLAIN_SUM = PLAIN_W.reduce((a, w) => a + w, 0);
function plainLayout(r) {
  let x = r * PLAIN_SUM;
  for (let k = 0; k < PLAIN.length; k++) if ((x -= PLAIN_W[k]) < 0) return PLAIN[k];
  return PLAIN[PLAIN.length - 1];
}
// By the layout's beard: the shadow of a road trip, or a beard grown out for the playoffs.
const facialOf = (b, r) => (b === 0 ? 'clean' : b === 1 ? (r < 0.5 ? 'stubble' : 'shadow') : r < 0.15 ? 'moustache' : r < 0.4 ? 'goatee' : 'trimmed');
const hex255 = (h, dflt) => {
  const s = /^#[0-9a-f]{6}$/i.test(String(h || '')) ? h : dflt;
  return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
};
const unit = (c) => c.map((v) => v / 255);

const cache = new Map();
// { layout, cell, style, skin, hair, lip, iris, seed }: the colours in 0..1, the cell as
// faceCell gives it, the hair style as hairMesh numbers it.
export function rinkFace(o) {
  const id = o.name ? `name:${o.name}` : `seed:${o.kind || 'skater'}:${o.seed ?? 0}`;
  const key = `${id}|${o.skin}|${o.hair}`;
  let f = cache.get(key);
  if (f) return f;
  const rand = (k) => hash(`face:${id}:${k}`) / 4294967296;
  const pick = actorFace(rand), medic = o.kind === 'medic';
  // (13 is the slot actorFace takes the layout from)
  const layout = medic ? pick.layout : plainLayout(rand(13));
  const skin = hex255(o.skin, '#e0b08c'), lip = faceLip(skin);
  f = {
    layout, cell: faceCell(layout), style: pick.hairStyle,
    skin: unit(skin), hair: unit(faceHair(hex255(o.hair, '#2a1c14'), layout)),
    lip: unit(medic ? lip : lip.map((c, i) => c + (skin[i] * 0.8 - c) * 0.35)),
    iris: unit(pick.iris), seed: (hash(`face:${id}:seed`) % 1000) / 20,
    paint: !medic, shape: SCULPT_HEADS[Math.floor(rand(21) * 3) % 3], weight: [0.3, 0.5, 0.5, 0.7][Math.floor(rand(23) * 4) % 4],
    facial: FACIAL_CODE[facialOf(FACE_LAYOUTS[layout].beard, rand(22))],
  };
  if (cache.size > 512) cache.clear();
  cache.set(key, f);
  return f;
}

// ── HIS FACE, MOVING ───────────────────────────────────────────────────────────────────────────
// What a player's face is doing now, from what he's doing (the rig's state, rig.js): the painted face's expression
// (gl/face-paint.js paintManFaceX, the close-up figure's channels). [knit, lift, lid, down, open, grin, shut]:
// inner brows knit and lifted, lids (-1 narrowed, +1 wide), mouth corners down, the mouth open, its corners up into a
// grin (+) or back off his teeth (-), and his eyes shut (0..1, over his blink). Nothing here decides anything: it reads
// the body and the world's clock. A goalie's is the same, under his mask.
const clamp01 = (v) => Math.max(0, Math.min(1, v));
export function rinkExpr(W, b) {
  const e = [0, 0, 0, 0, 0, 0, 0], T = W.t || 0, act = b.act, at = b.actT || 0;
  const put = (i, v) => { e[i] = Math.abs(v) > Math.abs(e[i]) ? v : e[i]; };
  // a man of his own: a little set in the mouth, by his seed
  e[3] = ((b.seed || 0) % 7) / 40;
  // skating hard he breathes through his mouth
  if ((b.effort || 0) > 0.8) put(4, 0.25 * clamp01((b.effort - 0.8) / 0.2));
  // into a shot: the jaw set, the teeth showing, eyes narrowed on it
  const sh = SHOTS[act];
  if (sh && at < sh.wind + 0.25) { const k = clamp01(at / Math.max(0.05, sh.wind)); put(0, 0.7 * k); put(2, -0.4 * k); put(5, -0.6 * k); }
  // gloves off: a snarl, and his teeth set behind it; throwing one, all of it
  if (b.guard || (b.foe && !b.stick)) { put(0, 0.9); put(2, -0.35); put(3, 0.5); put(5, -0.45); }
  if (act === 'punchR' || act === 'punchL' || act === 'jab' || act === 'hook' || act === 'uppercut') { put(0, 1); put(5, -0.85); put(4, 0.15); }
  if (act === 'taunt') { put(5, 0.7); put(1, 0.3); put(4, 0.35); }
  if (act === 'yank' || act === 'pull' || act === 'shove' || act === 'crosscheck') { put(0, 0.8); put(5, -0.7); }
  // rocked: the brows go up and in, the mouth comes open
  const rc = b.react || 0;
  if (rc > 0.05) { put(1, 0.7 * rc); put(0, 0.35 * rc); put(4, 0.4 * rc); }
  // the blow landing (rig.js `hit`): eyes screwed shut, the mouth knocked open and twisted
  if (b.hit) {
    const tau = T - b.hit.at;
    if (tau >= 0 && tau < 0.5) { const k = clamp01(1 - tau / 0.5) * Math.min(1.5, b.hit.k || 1); put(6, clamp01(1 - tau / 0.25)); put(0, 0.8 * k); put(4, 0.6 * k); put(5, -0.6 * k); put(2, -0.8 * k); }
  }
  if (act === 'stagger') { put(1, 0.6); put(4, 0.45); put(2, 0.4); }
  if (act === 'cover') { put(6, 0.8); put(0, 0.8); put(3, 0.6); }
  // down: out cold, eyes shut and the jaw slack; on his way up, dazed
  if (b.rag) { put(6, 1); put(4, 0.35); put(1, 0.3); }
  else if (b.blend) { put(6, 0.4 * (1 - (b.blend.t || 0))); put(1, 0.5); put(4, 0.3); }
  if (act === 'celebrate') { e[0] = 0; put(5, 1); put(4, 0.75); put(1, 0.45); put(2, 0.6); e[3] = 0; }
  if (act === 'slumped') { put(3, 0.85); put(1, 0.6); put(2, -0.25); }
  if (act === 'drink') { put(6, 0.5); put(4, 0.3); }
  // bleeding, it hurts: the brows knit and lifted together
  if ((b.bleeding || 0) > 0) { put(0, 0.5); put(1, 0.45); }
  return e;
}
