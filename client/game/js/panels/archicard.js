// ARCHIDECK CARDS ON THE CLIENT: the face's stylesheet, the photograph, the turn-over and the light on the foil.
//
// The face is drawn on the server (plugins/cards renderCard): a front with the photograph's spec on its photo slot
// (`data-archi`) and a back with the prose. This fills the slot with the subject shot in 3D and printed
// (card-photo.js archiPhoto), as two layers, the plate and the cut-out, so the foil (archicard.css) can lie between
// them and a big pull can step out of its frame. Until the shot lands, and wherever it can't be shot (no WebGL2),
// the slot keeps its drawn stand-in, so a card is never blank.
//
// THE LIGHT FOLLOWS THE POINTER. Over a card's front the pointer's place on it is written as --px / --py (0..1) and
// the front leans toward it (--rx / --ry); the stylesheet moves the plate and the cut-out by different amounts for
// depth, rakes the foil's colour across with it and parks the glint under it. Inside the pack reveal the card's
// own wrapper already leans (cardpack.js), so there the front only takes the light and never leans twice.
//
// Every card that reaches the page, however it got there (the log, the reveal, the Binder, a catalogue), is
// found by one observer, so nothing that shows a card has to know about any of this. Installed once.
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./archicard.css', import.meta.url));

export function ensureArchiCards() {
  if (document.getElementById('archicard-styles')) return;
  const s = document.createElement('style');
  s.id = 'archicard-styles';
  s.textContent = CSS;
  document.head.appendChild(s);
  // Turning a card over. Capture phase, and stopped there: the reveal treats a click on a card as zoom.
  document.addEventListener('click', (e) => {
    // the button on the front, or anywhere on a back that's showing instead of its front (one side at a time)
    const btn = e.target.closest?.('[data-archi-turn]');
    const back = !btn && e.target.closest?.('.card-face.archi.turned');
    const face = btn ? btn.closest('.card-face.archi') : back && back.querySelector('.archi-front')?.offsetParent === null ? back : null;
    if (!face) return;
    e.preventDefault();
    e.stopPropagation();
    face.classList.toggle('turned');
  }, true);
  document.addEventListener('pointermove', onMove, { passive: true });
  const scan = (root) => {
    for (const el of root.querySelectorAll?.('.archi-photo[data-archi]:not([data-shot])') || []) shoot(el);
  };
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n.matches?.('.archi-photo') ? n.parentNode : n);
  }).observe(document.body, { childList: true, subtree: true });
  scan(document);
}

let lit = null;
function onMove(e) {
  const front = e.target.closest?.('.archi-front');
  if (lit && lit !== front) settle(lit);
  if (!front) { lit = null; return; }
  lit = front;
  const r = front.getBoundingClientRect();
  if (!r.width) return;
  const px = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), py = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
  front.style.setProperty('--px', px.toFixed(3));
  front.style.setProperty('--py', py.toFixed(3));
  front.style.setProperty('--ry', ((px - 0.5) * 18).toFixed(2) + 'deg');
  front.style.setProperty('--rx', ((0.5 - py) * 14).toFixed(2) + 'deg');
  front.classList.add('lit');
}
function settle(front) {
  for (const k of ['--px', '--py', '--rx', '--ry']) front.style.removeProperty(k);
  front.classList.remove('lit');
}

let photoMod = null;
async function shoot(el) {
  el.dataset.shot = 'pending';
  let spec;
  try { spec = JSON.parse(el.dataset.archi); } catch { el.dataset.shot = 'none'; return; }
  photoMod ??= import('./card-photo.js');
  const shot = await (await photoMod).archiPhoto(spec).catch(() => null);
  if (!shot || !el.isConnected) { el.dataset.shot = 'none'; return; }
  const plate = document.createElement('img');
  plate.className = 'archi-img archi-plate-img'; plate.alt = ''; plate.src = shot.plate;
  el.appendChild(plate);
  // the cut-out goes on the FRONT, outside the photo's clip, so a big pull can stand over its own frame
  const cut = document.createElement('img');
  cut.className = 'archi-img archi-cut'; cut.alt = ''; cut.src = shot.cut;
  el.parentNode.insertBefore(cut, el.nextSibling);
  el.dataset.shot = 'done';
  el.parentNode.classList.add('shot');
}
