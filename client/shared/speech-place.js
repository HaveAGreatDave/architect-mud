// Where a speech bubble goes: in the empty space beside its speaker, never over them.
//
// The Room Stage (room-stage.js) and a room walked in GLASS (oneworld-speech.js) both used to pin the line over
// the head and clamp it onto the screen, so somebody close to the eye, whose head is above the top edge, had
// their line drawn on their face. This picks, in order: beside the body on the roomier side, the other side,
// above the head, and last the top corner on the roomier side. Beside comes first because the head point isn't the
// top of what's drawn: the attendant's eyes reach well over it, and further in some clips than others. The side a speaker's line took is kept while it still fits, so
// it doesn't flip from side to side as they shift.
//
// `head` is the projected point over the head and `feet` the one at the floor (either may be off screen;
// `feet` may be null), in px on a `w` by `h` box. The bubble's size is guessed from its text; the guess only
// decides what fits, since the returned anchor is pinned by the side the bubble grows from (`transform`).

const ABOVE = 60;   // headroom left over the head point for whatever's drawn above it
const MARGIN = 12, GAP = 10, CH_PX = 9, LINE_PX = 23, PAD_X = 28, PAD_Y = 34;

function sizeOf(text, w) {
  const bw = Math.min(340, w * 0.8, String(text).length * CH_PX + PAD_X);
  const lines = Math.ceil(String(text).length * CH_PX / Math.max(40, bw - PAD_X));
  return { bw, bh: lines * LINE_PX + PAD_Y };
}

// -> { x, y, tail } where tail is 'down' (above the head, anchor at the tail's tip), 'left' (to the right of the
// body, anchor at the bubble's left middle), 'right' (to its left, anchor at its right middle) or 'cornerL'/'cornerR'
// (anchor at the bubble's top-left or top-right). `memo` is a Map kept by the caller, by speaker.
export function placeBubble({ head, feet, w, h, text, name, memo }) {
  const { bw, bh } = sizeOf(text, w);
  const bodyH = feet && feet.y > head.y ? feet.y - head.y : h;
  const half = Math.max(40, bodyH * 0.22), cx = head.x;
  const midY = Math.max(MARGIN + bh / 2, Math.min(h - MARGIN - bh / 2, head.y + Math.min(bodyH, h) * 0.12));
  const fits = {
    down: () => head.y - GAP - bh - ABOVE >= MARGIN && cx >= 0 && cx <= w
      ? { x: Math.max(MARGIN + bw / 2, Math.min(w - MARGIN - bw / 2, cx)), y: head.y - GAP - ABOVE, tail: 'down' } : null,
    left: () => cx + half + GAP + bw <= w - MARGIN ? { x: Math.max(MARGIN, cx + half + GAP), y: midY, tail: 'left' } : null,
    right: () => cx - half - GAP - bw >= MARGIN ? { x: Math.min(w - MARGIN, cx - half - GAP), y: midY, tail: 'right' } : null,
  };
  const was = memo?.get(name);
  let at = was !== 'down' && was && fits[was]?.();
  if (!at) {
    // the roomier side first
    const order = w - cx >= cx ? ['left', 'right', 'down'] : ['right', 'left', 'down'];
    for (const k of order) if ((at = fits[k]())) break;
  }
  if (!at) at = w - cx >= cx ? { x: w - MARGIN, y: MARGIN, tail: 'cornerR' } : { x: MARGIN, y: MARGIN, tail: 'cornerL' };
  memo?.set(name, at.tail);
  return at;
}

// the inline style and class for a placed bubble
export function bubbleStyle(at) {
  return { cls: `say-${at.tail}`, style: `left:${at.x.toFixed(0)}px;top:${at.y.toFixed(0)}px` };
}
