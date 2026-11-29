// THE CARD CATALOGUE: a clear plastic binder of card pockets, opened over the game (plugins/cards catalogue.js).
//
// `thumb` answers `card_catalogue`: the binder's cards in pocket order, each with its server-rendered face (the
// shelf's own renderCard, so a card looks the same here as everywhere), and how many pockets it has. This draws them
// as a binder lying open: two pages of nine pockets, the plastic catching the light, and a page that turns when you
// go on. Click a card and it comes up out of its pocket, big, to be turned in the light and turned over; click
// again, or Escape, and it goes back. On a narrow screen it's one page at a time.
//
// ⚠ IT DECIDES NOTHING. Slotting, taking out, setting it out and picking it up are the typed verbs; this is a way of
// looking. The text record of what's in it is in the log whatever happens here.
import { sfx, esc, mountOverlay } from './minigame-common.js';
import { loadCss } from '../../../shared/dom.js';
import { ensureArchiCards } from './archicard.js';

const CSS = await loadCss(new URL('./card-catalogue.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('card-catalogue-css')) return;
  const s = document.createElement('style'); s.id = 'card-catalogue-css'; s.textContent = CSS; document.head.appendChild(s);
}

let open = null;

export function openCardCatalogue(msg) {
  ensureStyles();
  ensureArchiCards();
  open?.close();
  const cards = Array.isArray(msg.cards) ? msg.cards : [];
  const per = Number(msg.perPage) || 9, pockets = Math.max(per, Number(msg.pockets) || 54);
  const pages = Math.ceil(pockets / per);
  const narrow = () => window.matchMedia('(max-width: 760px)').matches;
  const state = { page: 0, lifted: null };

  const mounted = mountOverlay({
    id: 'card-catalogue-overlay',
    onKey: (e, close) => {
      if (state.lifted && (e.key === 'Escape' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); putBack(); return; }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); turn(1); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turn(-1); }
    },
    onClose: () => { if (open === api) open = null; },
    html: `<div class="cat-stage">
      <div class="cat-head"><b>${esc(msg.title || 'Card catalogue')}</b><span>${esc(msg.where || '')} · ${cards.length} of ${pockets} pockets</span>
        <button type="button" class="cat-x" aria-label="Close">✕</button></div>
      <div class="cat-binder" id="cat-binder">
        <div class="cat-page cat-left" id="cat-left"></div>
        <div class="cat-rings" aria-hidden="true">${'<i></i>'.repeat(4)}</div>
        <div class="cat-page cat-right" id="cat-right"></div>
        <div class="cat-leaf" id="cat-leaf" aria-hidden="true"><div class="cat-leaf-front"></div><div class="cat-leaf-back"></div></div>
      </div>
      <div class="cat-foot">
        <button type="button" class="cat-turn" data-d="-1" aria-label="Previous page">◀</button>
        <span id="cat-pg"></span>
        <button type="button" class="cat-turn" data-d="1" aria-label="Next page">▶</button>
      </div>
      <div class="cat-hint">${msg.own ? 'catalogue add &lt;card&gt; · catalogue remove &lt;card&gt; · catalogue set on &lt;table&gt;' : 'Click a card to take a closer look.'}</div>
      <div class="cat-lift" id="cat-lift" hidden></div>
    </div>`,
  });
  const ov = mounted.overlay;
  const $ = (id) => ov.querySelector('#' + id);

  // one page of pockets: the cards in it, and empty plastic where there's none
  function pageHtml(p) {
    if (p < 0 || p >= pages) return '<div class="cat-endpaper"></div>';
    let h = `<div class="cat-grid">`;
    for (let i = 0; i < per; i++) {
      const n = p * per + i, c = cards[n];
      h += c ? `<div class="cat-pocket full" data-n="${n}"><div class="cat-card">${c.face}</div><span class="cat-sheen"></span></div>`
        : `<div class="cat-pocket"><span class="cat-sheen"></span></div>`;
    }
    return h + `</div><div class="cat-folio">${p + 1}</div>`;
  }
  const step = () => (narrow() ? 1 : 2);
  function draw() {
    const s = step();
    $('cat-left').innerHTML = pageHtml(state.page);
    $('cat-right').innerHTML = s === 2 ? pageHtml(state.page + 1) : '';
    ov.querySelector('.cat-binder').classList.toggle('single', s === 1);
    $('cat-pg').textContent = s === 2 ? `pages ${state.page + 1}–${Math.min(pages, state.page + 2)} of ${pages}` : `page ${state.page + 1} of ${pages}`;
  }
  // The turn: a leaf the size of a page swings over the spine, and the pages under it change at its halfway mark,
  // when it's edge-on and hides both.
  let turning = false;
  function turn(d) {
    const s = step(), next = state.page + d * s;
    if (turning || next < 0 || next >= pages) return;
    turning = true;
    sfx('cards-slide');
    const leaf = $('cat-leaf');
    leaf.className = 'cat-leaf ' + (d > 0 ? 'fwd' : 'back') + (s === 1 ? ' single' : '');
    void leaf.offsetWidth;
    leaf.classList.add('go');
    setTimeout(() => { state.page = next; draw(); }, 260);
    setTimeout(() => { leaf.className = 'cat-leaf'; turning = false; }, 560);
  }
  function lift(n) {
    const c = cards[n];
    if (!c) return;
    state.lifted = n;
    sfx('cards-ui');
    const L = $('cat-lift');
    L.innerHTML = `<div class="cat-big cat-card">${c.face}</div><div class="cat-big-hint">${esc(c.name)} · ${esc(c.rarity)} · click to put it back</div>`;
    L.hidden = false;
    requestAnimationFrame(() => L.classList.add('on'));
  }
  function putBack() {
    const L = $('cat-lift');
    state.lifted = null;
    L.classList.remove('on');
    setTimeout(() => { if (state.lifted == null) { L.hidden = true; L.innerHTML = ''; } }, 220);
  }

  ov.addEventListener('click', (e) => {
    if (e.target.closest('.cat-x')) { mounted.close(); return; }
    const t = e.target.closest('.cat-turn');
    if (t) { turn(Number(t.dataset.d)); return; }
    // the turn-over control on a card (archicard.js) has already taken its own click
    if (e.target.closest('#cat-lift')) { if (!e.target.closest('.card-face.archi.turned, [data-archi-turn]')) putBack(); return; }
    const p = e.target.closest('.cat-pocket.full');
    if (p) lift(Number(p.dataset.n));
  });
  // the plastic catches the light where the pointer is
  ov.addEventListener('pointermove', (e) => {
    const b = $('cat-binder').getBoundingClientRect();
    ov.style.setProperty('--lx', ((e.clientX - b.left) / Math.max(1, b.width) * 100).toFixed(1) + '%');
    ov.style.setProperty('--ly', ((e.clientY - b.top) / Math.max(1, b.height) * 100).toFixed(1) + '%');
  }, { passive: true });
  const onResize = () => { state.page -= state.page % step(); draw(); };
  window.addEventListener('resize', onResize);
  const api = { close: () => { window.removeEventListener('resize', onResize); mounted.close(); } };
  open = api;
  sfx('cards-ui');
  draw();
  return api;
}
